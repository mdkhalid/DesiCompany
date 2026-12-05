import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Booking } from './entities/booking.entity';
import { BookingCharge } from './entities/booking-charge.entity';
import { Customer } from '../users/entities/customer.entity';
import { Provider } from '../users/entities/provider.entity';
import { ProviderService } from '../services/entities/provider-service.entity';
import { Message } from '../chat/entities/message.entity';
import { ChatGateway } from '../chat/chat.gateway';
import { BookingStatus } from '../common/enums/booking-status.enum';
import { getStatusChatTemplate, formatTemplate } from './chat-templates';
import { UserRole } from '../common/enums/user-role.enum';
import { PricingModel } from '../common/enums/pricing-model.enum';
import { ProviderAvailability } from '../services/entities/provider-availability.entity';
import { ProviderDateOverride } from '../services/entities/provider-date-override.entity';
import { ProviderBusySlot } from '../services/entities/provider-busy-slot.entity';
import { CommissionService } from '../commissions/commission.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationGateway } from '../notifications/notification.gateway';
import { PushNotificationsService } from '../push-notifications/push-notifications.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';
import { JobRequest } from '../quotes/entities/job-request.entity';
import { JobRequestStatus } from '../quotes/entities/job-request-status.enum';
import {
  CreateBookingDto,
  UpdateBookingStatusDto,
  RescheduleBookingDto,
  ProposeNewTimeDto,
} from './dto/create-booking.dto';
import { AddBookingChargeDto } from './dto/add-booking-charge.dto';
import { BookingServiceItem } from './entities/booking-service-item.entity';

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(BookingCharge)
    private readonly chargeRepository: Repository<BookingCharge>,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    @InjectRepository(Provider)
    private readonly providerRepository: Repository<Provider>,
    @InjectRepository(ProviderService)
    private readonly providerServiceRepository: Repository<ProviderService>,
    @InjectRepository(BookingServiceItem)
    private readonly bookingServiceItemRepository: Repository<BookingServiceItem>,
    @InjectRepository(Message)
    private readonly messageRepository: Repository<Message>,
    @InjectRepository(ProviderAvailability)
    private readonly availabilityRepository: Repository<ProviderAvailability>,
    @InjectRepository(ProviderDateOverride)
    private readonly dateOverrideRepository: Repository<ProviderDateOverride>,
    @InjectRepository(ProviderBusySlot)
    private readonly busySlotRepository: Repository<ProviderBusySlot>,
    @InjectRepository(JobRequest)
    private readonly jobRequestRepository: Repository<JobRequest>,
    private readonly chatGateway: ChatGateway,
    private readonly commissionService: CommissionService,
    private readonly notificationsService: NotificationsService,
    private readonly notificationGateway: NotificationGateway,
    private readonly pushNotificationsService: PushNotificationsService,
    private readonly loyaltyService: LoyaltyService,
    private readonly platformFeesService: PlatformFeesService,
  ) {}

  async createByUser(userId: string, dto: CreateBookingDto) {
    const customer = await this.customerRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found for this user');
    }
    return this.create({ ...dto, customerId: customer.id });
  }

  async create(dto: CreateBookingDto) {
    const customer = await this.customerRepository.findOne({
      where: { id: dto.customerId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const provider = await this.providerRepository.findOne({
      where: { id: dto.providerId },
      relations: { user: true },
    });
    if (!provider) {
      throw new NotFoundException('Provider not found');
    }
    if (!provider.isVerified) {
      throw new BadRequestException('Provider is not verified');
    }
    if (provider.isSoftBlocked) {
      throw new BadRequestException(
        'Provider is temporarily suspended due to outstanding commissions',
      );
    }

    await this.validateBookingSlot(
      provider.id,
      dto.scheduledDate,
      dto.estimatedHours,
    );

    const providerService = await this.providerServiceRepository.findOne({
      where: {
        id: dto.providerServiceId,
        provider: { id: provider.id },
        isActive: true,
      },
      relations: { category: true },
    });
    if (!providerService) {
      throw new NotFoundException('Provider service not found or inactive');
    }

    const booking = this.bookingRepository.create({
      customer,
      provider,
      providerService,
      pricingModel: providerService?.pricingModel ?? undefined,
      scheduledDate: new Date(dto.scheduledDate),
      description: dto.description,
      serviceAddress: dto.serviceAddress,
      serviceCity: dto.serviceCity,
      isEmergency: dto.isEmergency || false,
      status: BookingStatus.REQUESTED,
    });

    const saved = await this.bookingRepository.save(booking);

    // Add additional service items for multi-service booking
    if (dto.additionalServices && dto.additionalServices.length > 0) {
      let sequence = 1;
      for (const item of dto.additionalServices) {
        const additionalService = await this.providerServiceRepository.findOne({
          where: {
            id: item.providerServiceId,
            provider: { id: provider.id },
            isActive: true,
          },
        });
        if (additionalService) {
          const rate = Number(
            additionalService.fixedRate || additionalService.hourlyRate || 0,
          );
          const bookingItem = this.bookingServiceItemRepository.create({
            booking: saved,
            providerService: additionalService,
            sequenceOrder: sequence++,
            rateAtBooking: rate,
            estimatedHours: item.estimatedHours ?? null,
            estimatedDays: item.estimatedDays ?? null,
          });
          await this.bookingServiceItemRepository.save(bookingItem);
        }
      }
    }

    // Notify provider of new booking request (fire-and-forget)
    this.pushNotificationsService
      .sendToUser(
        provider.user.id,
        'New Booking Request',
        'You have a new booking request. Please review and respond.',
        { bookingId: saved.id },
      )
      .catch(() => {});

    return this.recalculateTotals(saved.id);
  }

  async findByCustomerUser(userId: string) {
    const customer = await this.customerRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!customer) return [];
    return this.findByCustomer(customer.id);
  }

  async findByProviderUser(userId: string) {
    const provider = await this.providerRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!provider) return [];
    return this.findByProvider(provider.id);
  }

  async findByCustomer(customerId: string) {
    return this.bookingRepository.find({
      where: { customer: { id: customerId } },
      relations: {
        provider: { user: true },
        providerService: { category: true },
        charges: true,
      },
      order: { createdAt: 'DESC' },
    });
  }

  async findByProvider(providerId: string) {
    return this.bookingRepository.find({
      where: { provider: { id: providerId } },
      relations: {
        customer: { user: true },
        providerService: { category: true },
        charges: true,
      },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string) {
    const booking = await this.bookingRepository.findOne({
      where: { id },
      relations: {
        customer: { user: true },
        provider: { user: true },
        providerService: { category: true },
        charges: true,
        quote: true,
      },
    });
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    return booking;
  }

  async updateStatus(
    id: string,
    dto: UpdateBookingStatusDto,
    userId: string,
    role: UserRole,
  ) {
    const booking = await this.findOne(id);

    this.validateStatusTransition(booking.status, dto.status, role);
    this.ensureBookingAccess(booking, userId, role);

    booking.status = dto.status;
    if (dto.status === BookingStatus.ACCEPTED && !booking.acceptedAt) {
      booking.acceptedAt = new Date();
    }
    const saved = await this.bookingRepository.save(booking);

    await this.sendStatusNotification(saved, dto.status);

    // Send a system message to the booking chat for status updates
    await this.sendBookingStatusChatMessage(saved, dto.status).catch((err) =>
      this.logger.warn(
        `Failed to save status chat message: ${(err as Error).message}`,
      ),
    );

    if (dto.status === BookingStatus.COMPLETED) {
      const recalculated = await this.recalculateTotals(saved.id);
      // Award loyalty points to customer for completed booking (retried,
      // idempotent by booking id so transient failures don't lose points).
      this.awardLoyaltyWithRetry(
        saved.customer.user.id,
        Number(recalculated.totalAmount),
        saved.id,
      ).catch((err) =>
        this.logger.error('Loyalty award retry loop crashed:', err),
      );

      // Close the associated job request if this booking was created from a quote
      if (saved.quote?.id) {
        const jobRequest = await this.jobRequestRepository.findOne({
          where: { acceptedQuoteId: saved.quote.id },
        });
        if (
          jobRequest &&
          jobRequest.status !== JobRequestStatus.CLOSED &&
          jobRequest.status !== JobRequestStatus.CANCELLED
        ) {
          jobRequest.status = JobRequestStatus.CLOSED;
          await this.jobRequestRepository.save(jobRequest);
        }
      }

      return recalculated;
    }

    return saved;
  }

  private async sendStatusNotification(
    booking: Booking,
    status: BookingStatus,
  ) {
    const providerName = `${booking.provider.firstName} ${booking.provider.lastName}`;
    const customerUser = booking.customer.user;

    const messages: Record<
      string,
      { userId: string; title: string; message: string }
    > = {
      [BookingStatus.ACCEPTED]: {
        userId: customerUser.id,
        title: 'Booking Accepted',
        message: `${providerName} has accepted your booking.`,
      },
      [BookingStatus.REJECTED]: {
        userId: customerUser.id,
        title: 'Booking Rejected',
        message: `${providerName} has rejected your booking.`,
      },
      [BookingStatus.ON_THE_WAY]: {
        userId: customerUser.id,
        title: 'Provider On The Way',
        message: `${providerName} is on the way to your location.`,
      },
      [BookingStatus.WORKING]: {
        userId: customerUser.id,
        title: 'Service Started',
        message: `${providerName} has started working on your service.`,
      },
      [BookingStatus.COMPLETED]: {
        userId: customerUser.id,
        title: 'Booking Completed',
        message: `${providerName} has completed your booking. Please rate your experience.`,
      },
      [BookingStatus.CANCELLED]: {
        userId: booking.provider.user.id,
        title: 'Booking Cancelled',
        message: 'A booking has been cancelled by the customer.',
      },
    };

    const notification = messages[status];
    if (notification) {
      // In-app notification
      // Tag the notification with the recipient's role context so dual-role
      // users only see it in the correct role's view.
      const recipientRole: UserRole =
        notification.userId === booking.provider.user.id
          ? UserRole.PROVIDER
          : UserRole.CUSTOMER;
      await this.notificationsService.create(
        notification.userId,
        notification.title,
        notification.message,
        'booking',
        { bookingId: booking.id },
        recipientRole,
      );

      // Push notification (fire-and-forget)
      this.pushNotificationsService
        .sendToUser(
          notification.userId,
          notification.title,
          notification.message,
          { bookingId: booking.id, status },
        )
        .catch(() => {});
    }
  }

  private async sendBookingStatusChatMessage(
    booking: Booking,
    status: BookingStatus,
  ): Promise<void> {
    const template = getStatusChatTemplate(status);
    if (!template) return; // no template defined for this status (e.g. REQUESTED)

    const providerName =
      `${booking.provider.firstName || ''} ${booking.provider.lastName || ''}`.trim();
    const customerName =
      `${booking.customer.firstName || ''} ${booking.customer.lastName || ''}`.trim();
    const customerUserId = booking.customer.user.id;
    const providerUserId = booking.provider.user.id;

    const placeholders = { providerName, customerName };
    const customerContent = formatTemplate(template.customer, placeholders);
    const providerContent = formatTemplate(template.provider, placeholders);

    await this.chatGateway.emitRoleSpecificSystemMessage(
      booking.id,
      customerUserId,
      providerUserId,
      customerContent,
      providerContent,
      { type: 'status_update', status },
    );
  }

  async reschedule(
    id: string,
    dto: RescheduleBookingDto,
    userId: string,
    role: UserRole,
  ) {
    const booking = await this.findOne(id);
    this.ensureBookingAccess(booking, userId, role);

    if (
      booking.status === BookingStatus.COMPLETED ||
      booking.status === BookingStatus.CANCELLED ||
      booking.status === BookingStatus.REJECTED
    ) {
      throw new BadRequestException(
        'Cannot reschedule a completed, cancelled, or rejected booking',
      );
    }

    booking.scheduledDate = new Date(dto.scheduledDate);
    return this.bookingRepository.save(booking);
  }

  async proposeNewTime(
    id: string,
    dto: ProposeNewTimeDto,
    userId: string,
    role: UserRole,
  ) {
    const booking = await this.findOne(id);
    this.ensureBookingAccess(booking, userId, role);

    if (
      booking.status === BookingStatus.COMPLETED ||
      booking.status === BookingStatus.CANCELLED ||
      booking.status === BookingStatus.REJECTED
    ) {
      throw new BadRequestException(
        'Cannot propose new time for a completed, cancelled, or rejected booking',
      );
    }

    booking.proposedDate = new Date(dto.proposedDate);
    booking.status = BookingStatus.PROPOSED_NEW_TIME;
    const saved = await this.bookingRepository.save(booking);

    // Notify the other party about the proposal
    const providerName = `${booking.provider.firstName} ${booking.provider.lastName}`;
    const notifyUserId =
      role === UserRole.PROVIDER
        ? booking.customer.user.id
        : booking.provider.user.id;
    const proposeBy =
      role === UserRole.PROVIDER ? providerName : 'The customer';

    await this.notificationsService.create(
      notifyUserId,
      'New Time Proposed',
      `${proposeBy} proposed a new time for the service.`,
      'booking',
      { bookingId: saved.id },
      role === UserRole.PROVIDER ? UserRole.CUSTOMER : UserRole.PROVIDER,
    );

    this.pushNotificationsService
      .sendToUser(
        notifyUserId,
        'New Time Proposed',
        `${proposeBy} proposed a new time for the service.`,
        { bookingId: saved.id },
      )
      .catch(() => {});

    return saved;
  }

  async respondToProposal(
    id: string,
    accept: boolean,
    userId: string,
    role: UserRole,
  ) {
    const booking = await this.findOne(id);

    if (booking.status !== BookingStatus.PROPOSED_NEW_TIME) {
      throw new BadRequestException('No active time proposal for this booking');
    }

    this.ensureBookingAccess(booking, userId, role);

    if (accept) {
      if (booking.proposedDate) {
        booking.scheduledDate = booking.proposedDate;
      }
      booking.status = BookingStatus.REQUESTED;
      booking.proposedDate = null;
    } else {
      booking.proposedDate = null;
      booking.status = BookingStatus.REQUESTED;
    }

    const saved = await this.bookingRepository.save(booking);

    // Notify the proposer
    const notifyUserId =
      role === UserRole.PROVIDER
        ? booking.customer.user.id
        : booking.provider.user.id;
    const decision = accept ? 'accepted' : 'declined';

    await this.notificationsService.create(
      notifyUserId,
      `Proposal ${decision.charAt(0).toUpperCase() + decision.slice(1)}`,
      `The proposed new time has been ${decision}.`,
      'booking',
      { bookingId: saved.id },
      role === UserRole.PROVIDER ? UserRole.CUSTOMER : UserRole.PROVIDER,
    );

    this.pushNotificationsService
      .sendToUser(
        notifyUserId,
        `Proposal ${decision.charAt(0).toUpperCase() + decision.slice(1)}`,
        `The proposed new time has been ${decision}.`,
        { bookingId: saved.id },
      )
      .catch(() => {});

    return saved;
  }

  async addCharge(dto: AddBookingChargeDto, userId: string, role: UserRole) {
    const booking = await this.findOne(dto.bookingId);

    if (role === UserRole.PROVIDER && booking.provider.user.id !== userId) {
      throw new ForbiddenException(
        'You can only add charges to your own bookings',
      );
    }

    if (
      booking.status !== BookingStatus.ACCEPTED &&
      booking.status !== BookingStatus.ON_THE_WAY &&
      booking.status !== BookingStatus.WORKING
    ) {
      throw new BadRequestException(
        'Charges can only be added while booking is in progress',
      );
    }

    const charge = this.chargeRepository.create({
      booking,
      chargeType: dto.chargeType,
      amount: dto.amount,
      description: dto.description,
    });
    await this.chargeRepository.save(charge);

    return this.recalculateTotals(booking.id);
  }

  async removeCharge(chargeId: string, userId: string, role: UserRole) {
    const charge = await this.chargeRepository.findOne({
      where: { id: chargeId },
      relations: { booking: { provider: { user: true } } },
    });
    if (!charge) {
      throw new NotFoundException('Charge not found');
    }

    if (
      role === UserRole.PROVIDER &&
      charge.booking.provider.user.id !== userId
    ) {
      throw new ForbiddenException(
        'You can only remove charges from your own bookings',
      );
    }

    await this.chargeRepository.remove(charge);
    return this.recalculateTotals(charge.booking.id);
  }

  /**
   * Parse a scheduledDate string (YYYY-MM-DDTHH:MM:SSZ) WITHOUT timezone
   * conversion. The app encodes the provider's wall-clock time as a UTC label,
   * so we must read the literal date/time parts, not the server-local ones.
   */
  private parseScheduledParts(scheduledDate: string) {
    const dateStr = scheduledDate.slice(0, 10);
    const timePart = scheduledDate.slice(11, 16) || '00:00';
    const [hh, mm] = timePart.split(':').map((n) => Number(n));
    const [y, mo, d] = dateStr.split('-').map((n) => Number(n));
    const dayOfWeek = new Date(y, mo - 1, d).getDay();
    return { dateStr, minutes: hh * 60 + mm, dayOfWeek };
  }

  private async validateBookingSlot(
    providerId: string,
    scheduledDate: string,
    estimatedHours?: number,
  ) {
    const {
      dateStr,
      minutes: bookingMinutes,
      dayOfWeek,
    } = this.parseScheduledParts(scheduledDate);
    const durationHours =
      estimatedHours && estimatedHours > 0 ? estimatedHours : 1;
    const bookingEnd = bookingMinutes + durationHours * 60;

    const override = await this.dateOverrideRepository.findOne({
      where: { provider: { id: providerId }, overrideDate: dateStr },
    });

    if (override) {
      if (!override.isAvailable) {
        throw new BadRequestException(
          `Provider is not available on ${dateStr}: ${override.reason || 'day off'}`,
        );
      }
      if (override.startTime && override.endTime) {
        const [sH, sM] = override.startTime.split(':').map(Number);
        const [eH, eM] = override.endTime.split(':').map(Number);
        const overrideStart = sH * 60 + sM;
        const overrideEnd = eH * 60 + eM;
        if (bookingMinutes < overrideStart || bookingMinutes >= overrideEnd) {
          throw new BadRequestException(
            `Booking time falls outside provider's special hours (${override.startTime}-${override.endTime}) on ${dateStr}`,
          );
        }
      }
      return;
    }

    const availabilities = await this.availabilityRepository.find({
      where: { provider: { id: providerId }, dayOfWeek },
    });

    if (availabilities.length === 0) {
      throw new BadRequestException(
        'Provider is not available on this day of the week',
      );
    }

    const inAnySlot = availabilities.some((a) => {
      const [sH, sM] = a.startTime.split(':').map(Number);
      const [eH, eM] = a.endTime.split(':').map(Number);
      const slotStart = sH * 60 + sM;
      const slotEnd = eH * 60 + eM;
      return bookingMinutes >= slotStart && bookingMinutes < slotEnd;
    });

    if (!inAnySlot) {
      throw new BadRequestException(
        "Booking time falls outside provider's available hours",
      );
    }

    const conflictingBookings = await this.bookingRepository.find({
      where: {
        provider: { id: providerId },
        status: In([
          BookingStatus.REQUESTED,
          BookingStatus.ACCEPTED,
          BookingStatus.ON_THE_WAY,
          BookingStatus.WORKING,
        ]),
      },
      select: { id: true, scheduledDate: true, estimatedHours: true },
    });

    // Check provider-marked busy slots
    const busySlots = await this.busySlotRepository.find({
      where: { provider: { id: providerId }, busyDate: dateStr },
    });
    const inBusySlot = busySlots.some((bs) => {
      const [bsH, bsM] = bs.startTime.split(':').map(Number);
      const [beH, beM] = bs.endTime.split(':').map(Number);
      const busyStart = bsH * 60 + bsM;
      const busyEnd = beH * 60 + beM;
      return bookingMinutes < busyEnd && bookingEnd > busyStart;
    });
    if (inBusySlot) {
      throw new BadRequestException(
        'Provider is not available during this time',
      );
    }

    const hasConflict = conflictingBookings.some((b) => {
      // Compare wall-clock parts, not server-local Date fields
      const iso = b.scheduledDate.toISOString();
      if (iso.slice(0, 10) !== dateStr) return false;
      const [bh, bm] = iso.slice(11, 16).split(':').map(Number);
      const bStart = bh * 60 + bm;
      const bDuration =
        b.estimatedHours && b.estimatedHours > 0 ? b.estimatedHours : 1;
      const bEnd = bStart + bDuration * 60;
      return bookingMinutes < bEnd && bookingEnd > bStart;
    });

    if (hasConflict) {
      throw new BadRequestException(
        'This time slot conflicts with an existing booking',
      );
    }
  }

  private async recalculateTotals(bookingId: string) {
    const booking = await this.bookingRepository.findOne({
      where: { id: bookingId },
      relations: {
        providerService: { category: true },
        provider: true,
        charges: true,
        serviceItems: { providerService: { category: true } },
        quote: true,
      },
    });
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const hasQuote = !!booking.quote;
    const hasService = !!booking.providerService;
    const hasItems = booking.serviceItems && booking.serviceItems.length > 0;

    // Nothing to compute — nothing has been set yet or booking is quoted-only.
    if (!hasService && !hasItems && !hasQuote) {
      return booking;
    }

    // ── Determine base service amount ──
    let baseAmount = 0;
    if (hasQuote) {
      // For quote-accepted bookings, the agreed quote amount is the base.
      baseAmount = Number(booking.quote.amount);
    } else if (hasService) {
      const service = booking.providerService;
      const model =
        service.pricingModel ??
        booking.pricingModel ??
        this.inferPricingModelFromRates(service);
      switch (model) {
        case PricingModel.HOURLY: {
          baseAmount =
            Number(service.hourlyRate ?? 0) *
            Number(booking.estimatedHours ?? 0);
          break;
        }
        case PricingModel.DAILY: {
          baseAmount =
            Number(service.dailyRate ?? 0) * Number(booking.estimatedDays ?? 0);
          break;
        }
        case PricingModel.PER_UNIT: {
          baseAmount =
            Number(service.unitRate ?? 0) * Number(booking.unitCount ?? 0);
          break;
        }
        case PricingModel.FIXED: {
          baseAmount = Number(service.fixedRate ?? 0);
          break;
        }
        case PricingModel.QUOTE_BASED:
        default: {
          baseAmount = 0;
          break;
        }
      }
    }

    // Add additional service items to base amount
    const additionalServiceTotal = (booking.serviceItems || []).reduce(
      (sum, item) => {
        if (item.estimatedHours) {
          return sum + Number(item.rateAtBooking) * Number(item.estimatedHours);
        }
        if (item.estimatedDays) {
          return sum + Number(item.rateAtBooking) * Number(item.estimatedDays);
        }
        return sum + Number(item.rateAtBooking);
      },
      0,
    );
    baseAmount += additionalServiceTotal;

    // Apply multi-service bundle discount if more than 1 service
    const totalServiceCount = 1 + (booking.serviceItems?.length || 0);
    if (totalServiceCount > 1) {
      const bundleDiscount = parseFloat(
        process.env.MULTI_SERVICE_BUNDLE_DISCOUNT || '10',
      );
      baseAmount = baseAmount * (1 - bundleDiscount / 100);
    }

    // Apply emergency multiplier if this is an emergency booking
    if (booking.isEmergency) {
      const emergencyMultiplier = parseFloat(
        process.env.EMERGENCY_PRICE_MULTIPLIER || '1.5',
      );
      baseAmount = baseAmount * emergencyMultiplier;
    }

    // ── Service amount = base + extra charges (excluding fee & gst) ──
    const serviceAmount =
      baseAmount +
      (booking.charges || []).reduce(
        (sum, charge) =>
          charge.chargeType === 'convenience_fee' || charge.chargeType === 'gst'
            ? sum
            : sum + Number(charge.amount),
        0,
      );

    // ── Convenience fee ──
    const fee = await this.platformFeesService.getConvenienceFee(serviceAmount);
    booking.convenienceFee = fee.finalFee;
    await this.upsertCharge(
      'convenience_fee',
      'Platform convenience fee',
      fee.finalFee,
      booking,
    );

    // ── GST on (service amount + convenience fee) ──
    const gstRate = parseFloat(process.env.GST_RATE || '0.18');
    const gstAmount =
      Math.round((serviceAmount + fee.finalFee) * gstRate * 100) / 100;
    booking.gstAmount = gstAmount;
    await this.upsertCharge('gst', 'GST', gstAmount, booking);

    // ── Commission (provider → category → global → default) ──
    const providerId = booking.provider?.id;
    const categoryId = booking.providerService?.category?.id;
    const commission = await this.commissionService.resolveCommission(
      serviceAmount,
      providerId,
      categoryId,
      { providerCreatedAt: booking.provider?.providerCreatedAt },
    );

    // ── Final totals ──
    const totalAmount = serviceAmount + fee.finalFee + gstAmount;
    booking.totalAmount = totalAmount;
    booking.commissionAmount = commission.amount;
    booking.providerAmount = serviceAmount - commission.amount;
    booking.commissionWaived = !!commission.waived;
    booking.commissionWaivedReason = commission.waivedReason;

    return this.bookingRepository.save(booking);
  }

  private async upsertCharge(
    chargeType: string,
    description: string,
    amount: number,
    booking: Booking,
  ) {
    const existing = (booking.charges || []).find(
      (c) => c.chargeType === chargeType,
    );
    if (amount > 0) {
      if (existing) {
        existing.amount = amount;
        await this.chargeRepository.save(existing);
      } else {
        const charge = this.chargeRepository.create({
          booking: { id: booking.id },
          chargeType,
          amount,
          description,
        });
        await this.chargeRepository.save(charge);
      }
    } else if (existing) {
      await this.chargeRepository.remove(existing);
    }
  }

  private inferPricingModelFromRates(service: ProviderService): PricingModel {
    if (service.fixedRate) return PricingModel.FIXED;
    if (service.hourlyRate) return PricingModel.HOURLY;
    if (service.dailyRate) return PricingModel.DAILY;
    if (service.unitRate) return PricingModel.PER_UNIT;
    return PricingModel.FIXED;
  }

  private validateStatusTransition(
    current: BookingStatus,
    next: BookingStatus,
    role: UserRole,
  ) {
    const allowedTransitions: Record<BookingStatus, BookingStatus[]> = {
      [BookingStatus.REQUESTED]: [
        BookingStatus.ACCEPTED,
        BookingStatus.REJECTED,
        BookingStatus.CANCELLED,
        BookingStatus.PROPOSED_NEW_TIME,
      ],
      [BookingStatus.ACCEPTED]: [
        BookingStatus.ON_THE_WAY,
        BookingStatus.CANCELLED,
        BookingStatus.PROPOSED_NEW_TIME,
      ],
      [BookingStatus.ON_THE_WAY]: [BookingStatus.WORKING],
      [BookingStatus.WORKING]: [BookingStatus.COMPLETED],
      [BookingStatus.COMPLETED]: [],
      [BookingStatus.CANCELLED]: [],
      [BookingStatus.REJECTED]: [],
      [BookingStatus.PROPOSED_NEW_TIME]: [
        BookingStatus.REQUESTED,
        BookingStatus.CANCELLED,
      ],
    };

    if (!allowedTransitions[current]?.includes(next)) {
      throw new BadRequestException(
        `Cannot transition from ${current} to ${next}`,
      );
    }

    const providerOnlyStatuses = [
      BookingStatus.ACCEPTED,
      BookingStatus.REJECTED,
      BookingStatus.ON_THE_WAY,
      BookingStatus.WORKING,
      BookingStatus.COMPLETED,
    ];
    if (
      providerOnlyStatuses.includes(next) &&
      role !== UserRole.PROVIDER &&
      role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException(
        'Only providers can perform this status update',
      );
    }
  }

  private ensureBookingAccess(
    booking: Booking,
    userId: string,
    role: UserRole,
  ) {
    if (role === UserRole.ADMIN) {
      return;
    }
    if (role === UserRole.CUSTOMER && booking.customer.user.id !== userId) {
      throw new ForbiddenException('You can only access your own bookings');
    }
    if (role === UserRole.PROVIDER && booking.provider.user.id !== userId) {
      throw new ForbiddenException('You can only access your own bookings');
    }
  }

  /**
   * Awards loyalty points with a bounded retry. Safe to retry because
   * `awardPointsForBooking` is idempotent per booking id, so a retried call
   * after a transient failure will not double-award.
   */
  private async awardLoyaltyWithRetry(
    userId: string,
    amount: number,
    bookingId: string,
    attempts = 3,
  ): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await this.loyaltyService.awardPointsForBooking(
          userId,
          amount,
          bookingId,
        );
        return;
      } catch (err) {
        lastError = err;
        this.logger.warn(
          `Loyalty award attempt ${attempt}/${attempts} failed for booking ${bookingId}: ${(err as Error).message}`,
        );
        if (attempt < attempts) {
          await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        }
      }
    }
    this.logger.error(
      `Loyalty award permanently failed for booking ${bookingId} after ${attempts} attempts`,
      lastError as Error,
    );
  }
}
