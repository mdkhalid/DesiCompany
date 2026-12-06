import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, LessThan, IsNull, Not } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { Booking } from '../bookings/entities/booking.entity';
import { Payment } from './entities/payment.entity';
import { Wallet } from './entities/wallet.entity';
import { Transaction } from './entities/transaction.entity';
import { PaymentGatewayFactory } from './gateways/payment-gateway.factory';
import { PaymentGatewayType } from '../common/enums/payment-gateway-type.enum';
import { PaymentMethod } from '../common/enums/payment-method.enum';
import { PaymentStatus } from '../common/enums/payment-status.enum';
import { TransactionSource } from '../common/enums/transaction-source.enum';
import { BookingStatus } from '../common/enums/booking-status.enum';
import { UserRole } from '../common/enums/user-role.enum';
import { SoftBlockService } from './soft-block.service';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';
import { ProviderSubscription } from '../platform-fees/entities/provider-subscription.entity';
import { ProviderSubscriptionPlan } from '../platform-fees/entities/provider-subscription-plan.entity';
import { PlatformFeeConfig } from '../platform-fees/entities/platform-fee-config.entity';
import { Provider } from '../users/entities/provider.entity';
import { CustomerMembership } from '../platform-fees/entities/customer-membership.entity';
import { CustomerMembershipPlan } from '../platform-fees/entities/customer-membership-plan.entity';
import { AccountsService } from '../accounts/accounts.service';
import { LedgerEntryType } from '../accounts/entities/ledger-entry.entity';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Wallet)
    private readonly walletRepository: Repository<Wallet>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Provider)
    private readonly providerRepository: Repository<Provider>,
    @InjectRepository(ProviderSubscription)
    private readonly subscriptionRepository: Repository<ProviderSubscription>,
    @InjectRepository(ProviderSubscriptionPlan)
    private readonly planRepository: Repository<ProviderSubscriptionPlan>,
    @InjectRepository(CustomerMembership)
    private readonly membershipRepository: Repository<CustomerMembership>,
    @InjectRepository(CustomerMembershipPlan)
    private readonly membershipPlanRepository: Repository<CustomerMembershipPlan>,
    @InjectRepository(PlatformFeeConfig)
    private readonly feeConfigRepository: Repository<PlatformFeeConfig>,
    private readonly paymentGatewayFactory: PaymentGatewayFactory,
    private readonly softBlockService: SoftBlockService,
    private readonly platformFeesService: PlatformFeesService,
    private readonly accountsService: AccountsService,
    private readonly dataSource: DataSource,
  ) {}

  async createOrderForSubscription(planId: string, userId: string) {
    const provider = await this.providerRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!provider) throw new NotFoundException('Provider profile not found');

    const plan = await this.planRepository.findOne({
      where: { id: planId, isActive: true },
    });
    if (!plan) throw new NotFoundException('Subscription plan not found');

    const existingSub = await this.subscriptionRepository.findOne({
      where: { provider: { id: provider.id }, status: 'active' },
    });
    if (existingSub) {
      throw new BadRequestException('You already have an active subscription');
    }

    const featureConfig = await this.feeConfigRepository.findOne({
      where: { configKey: 'feature_provider_subscriptions' },
    });
    const isEnabled =
      featureConfig?.isActive !== false &&
      featureConfig?.configValue?.enabled !== false;
    if (!isEnabled) {
      throw new BadRequestException('Subscriptions are currently disabled');
    }

    const isChargeable = featureConfig?.configValue?.chargeable !== false;

    if (!isChargeable || Number(plan.price) <= 0) {
      const sub = await this.platformFeesService.assignSubscription(
        provider.id,
        planId,
      );
      return { status: 'free', subscription: sub };
    }

    const gateway = await this.paymentGatewayFactory.getDefault();
    const gatewayType = gateway.getName() as PaymentGatewayType;

    if (gatewayType === PaymentGatewayType.CASH) {
      throw new BadRequestException('Cash not supported for subscriptions');
    }

    const amountPaise = Math.round(Number(plan.price) * 100);
    const order = await gateway.createOrder({
      amount: amountPaise,
      currency: 'INR',
      bookingId: `sub_${planId}`,
      customerPhone: '',
    });

    const payment = this.paymentRepository.create({
      method: PaymentMethod.ONLINE,
      status: PaymentStatus.PENDING,
      amount: Number(plan.price),
      gateway: gatewayType,
      gatewayOrderId: order.gatewayOrderId,
      transactionId: order.gatewayOrderId,
      purposeType: 'subscription',
      purposeId: provider.id,
      metadata: { planId },
    });
    await this.paymentRepository.save(payment);

    const lastPayment = await this.paymentRepository.findOne({
      where: { purposeId: provider.id, status: PaymentStatus.SUCCESS },
      order: { createdAt: 'DESC' },
    });

    return {
      status: 'chargeable',
      gatewayOrderId: order.gatewayOrderId,
      keyId: order.keyId,
      amount: amountPaise,
      currency: order.currency,
      paymentId: payment.id,
      planId,
      preferredMethod: lastPayment?.gatewayResponse
        ? this.extractMethodFromResponse(lastPayment.gatewayResponse)
        : undefined,
    };
  }

  async verifySubscriptionPayment(
    planId: string,
    userId: string,
    razorpayPaymentId: string,
    razorpayOrderId: string,
    _razorpaySignature: string,
  ): Promise<{ status: string; subscription?: any }> {
    const payment = await this.paymentRepository.findOne({
      where: { gatewayOrderId: razorpayOrderId },
    });
    if (!payment) throw new NotFoundException('Payment record not found');

    if (payment.status === PaymentStatus.SUCCESS) {
      const sub = await this.subscriptionRepository.findOne({
        where: { provider: { user: { id: userId } } },
        relations: { plan: true },
      });
      return { status: 'success', subscription: sub };
    }

    try {
      const gateway = await this.paymentGatewayFactory.getByType(
        payment.gateway,
      );
      const gatewayStatus = await gateway.getStatus(razorpayOrderId);

      if (gatewayStatus.status === 'success') {
        payment.status = PaymentStatus.SUCCESS;
        payment.transactionId = razorpayPaymentId;
        payment.gatewayResponse = JSON.stringify(gatewayStatus);
        await this.paymentRepository.save(payment);

        const provider = await this.providerRepository.findOne({
          where: { user: { id: userId } },
        });

        const sub = provider
          ? await this.platformFeesService.activateSubscriptionPayment(
              provider.id,
              userId,
              payment.id,
              payment.amount,
              planId,
            )
          : null;

        if (sub && payment.amount > 0) {
          await this.recordPaymentTransaction(
            userId,
            payment.amount,
            `Subscription: ${sub.plan?.name || planId}`,
          );
        }

        return { status: 'success', subscription: sub };
      }

      if (gatewayStatus.status === 'failed') {
        payment.status = PaymentStatus.FAILED;
        payment.gatewayResponse = JSON.stringify(gatewayStatus);
        await this.paymentRepository.save(payment);
        return { status: 'failed' };
      }

      return { status: 'pending' };
    } catch (err) {
      this.logger.warn(
        `Payment verification failed for order ${razorpayOrderId}: ${(err as Error).message}`,
      );
      return { status: 'pending' };
    }
  }

  private async recordPaymentTransaction(
    userId: string,
    amount: number,
    description: string,
  ) {
    try {
      let wallet = await this.walletRepository.findOne({
        where: { user: { id: userId } },
      });
      if (!wallet) {
        wallet = this.walletRepository.create({
          user: { id: userId },
          balance: 0,
        });
        wallet = await this.walletRepository.save(wallet);
      }
      const tx = this.transactionRepository.create({
        wallet,
        type: 'subscription_charge',
        amount: -amount,
        description,
        balanceAfter: Number(wallet.balance),
      });
      await this.transactionRepository.save(tx);
    } catch (err) {
      this.logger.warn(
        `Failed to record payment transaction: ${(err as Error).message}`,
      );
    }
  }

  private extractMethodFromResponse(response: string): string | undefined {
    try {
      const parsed = JSON.parse(response) as Record<string, unknown>;
      const method = parsed?.['method'] ?? parsed?.['payment_method'];
      return typeof method === 'string' ? method : undefined;
    } catch {
      return undefined;
    }
  }

  async createOrderForMembership(
    planId: string,
    userId: string,
    billingCycle: 'monthly' | 'yearly' = 'monthly',
  ) {
    const plan = await this.membershipPlanRepository.findOne({
      where: { id: planId, isActive: true },
    });
    if (!plan) throw new NotFoundException('Membership plan not found');

    const existing = await this.membershipRepository.findOne({
      where: { customer: { id: userId }, status: 'active' },
    });
    if (existing) {
      throw new BadRequestException('You already have an active membership');
    }

    const featureConfig = await this.feeConfigRepository.findOne({
      where: { configKey: 'feature_customer_memberships' },
    });
    const isEnabled =
      featureConfig?.isActive !== false &&
      featureConfig?.configValue?.enabled !== false;
    if (!isEnabled) {
      throw new BadRequestException('Memberships are currently disabled');
    }

    const isChargeable = featureConfig?.configValue?.chargeable !== false;
    const price =
      billingCycle === 'yearly'
        ? Number(plan.yearlyPrice)
        : Number(plan.monthlyPrice);

    if (!isChargeable || price <= 0) {
      const membership =
        await this.platformFeesService.assignCustomerMembership(
          userId,
          planId,
          billingCycle,
        );
      return { status: 'free', membership };
    }

    const gateway = await this.paymentGatewayFactory.getDefault();
    const gatewayType = gateway.getName() as PaymentGatewayType;

    if (gatewayType === PaymentGatewayType.CASH) {
      throw new BadRequestException('Cash not supported for memberships');
    }

    const amountPaise = Math.round(price * 100);
    const order = await gateway.createOrder({
      amount: amountPaise,
      currency: 'INR',
      bookingId: `mem_${planId}`,
      customerPhone: '',
    });

    const payment = this.paymentRepository.create({
      method: PaymentMethod.ONLINE,
      status: PaymentStatus.PENDING,
      amount: price,
      gateway: gatewayType,
      gatewayOrderId: order.gatewayOrderId,
      transactionId: order.gatewayOrderId,
      purposeType: 'membership',
      purposeId: userId,
      metadata: { planId, billingCycle },
    });
    await this.paymentRepository.save(payment);

    const lastPayment = await this.paymentRepository.findOne({
      where: { purposeId: userId, status: PaymentStatus.SUCCESS },
      order: { createdAt: 'DESC' },
    });

    return {
      status: 'chargeable',
      gatewayOrderId: order.gatewayOrderId,
      keyId: order.keyId,
      amount: amountPaise,
      currency: order.currency,
      paymentId: payment.id,
      planId,
      billingCycle,
      preferredMethod: lastPayment?.gatewayResponse
        ? this.extractMethodFromResponse(lastPayment.gatewayResponse)
        : undefined,
    };
  }

  async verifyMembershipPayment(
    planId: string,
    userId: string,
    razorpayPaymentId: string,
    razorpayOrderId: string,
    razorpaySignature: string,
    billingCycle: 'monthly' | 'yearly' = 'monthly',
  ): Promise<{ status: string; membership?: any }> {
    const payment = await this.paymentRepository.findOne({
      where: { gatewayOrderId: razorpayOrderId },
    });
    if (!payment) throw new NotFoundException('Payment record not found');

    if (payment.status === PaymentStatus.SUCCESS) {
      const membership = await this.membershipRepository.findOne({
        where: { customer: { id: userId } },
        relations: { plan: true },
      });
      return { status: 'success', membership };
    }

    try {
      const gateway = await this.paymentGatewayFactory.getByType(
        payment.gateway,
      );
      const gatewayStatus = await gateway.getStatus(razorpayOrderId);

      if (gatewayStatus.status === 'success') {
        payment.status = PaymentStatus.SUCCESS;
        payment.transactionId = razorpayPaymentId;
        payment.gatewayResponse = JSON.stringify(gatewayStatus);
        await this.paymentRepository.save(payment);

        const membership =
          await this.platformFeesService.activateMembershipPayment(
            userId,
            userId,
            payment.id,
            payment.amount,
            planId,
            billingCycle,
          );

        if (membership && payment.amount > 0) {
          await this.recordPaymentTransaction(
            userId,
            payment.amount,
            `Membership: ${membership.plan?.name || planId}`,
          );
        }

        return { status: 'success', membership };
      }

      if (gatewayStatus.status === 'failed') {
        payment.status = PaymentStatus.FAILED;
        payment.gatewayResponse = JSON.stringify(gatewayStatus);
        await this.paymentRepository.save(payment);
        return { status: 'failed' };
      }

      return { status: 'pending' };
    } catch (err) {
      this.logger.warn(
        `Membership payment verification failed for order ${razorpayOrderId}: ${(err as Error).message}`,
      );
      return { status: 'pending' };
    }
  }

  // Arbitrary but fixed advisory-lock id. Every ECS task runs this cron on the
  // same schedule; without a cluster-wide lock, N tasks reconcile the same
  // stuck payments concurrently and can double-credit the same provider wallet.
  private static readonly RECONCILE_LOCK_KEY = 728401993;

  @Cron('0 */15 * * * *')
  async reconcileStuckPayments() {
    // pg advisory locks are session-scoped, so acquire and release MUST happen
    // on the same pooled connection. Hold a dedicated query runner for both.
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();

    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const [row] = await queryRunner.query(
        'SELECT pg_try_advisory_lock($1) AS acquired',
        [PaymentsService.RECONCILE_LOCK_KEY],
      );
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      if (row?.acquired !== true) {
        this.logger.debug(
          'Payment reconciliation already running on another instance — skipping',
        );
        return;
      }

      try {
        await this.runReconciliation();
      } finally {
        await queryRunner.query('SELECT pg_advisory_unlock($1)', [
          PaymentsService.RECONCILE_LOCK_KEY,
        ]);
      }
    } catch (err) {
      this.logger.warn(
        `Payment reconciliation could not start: ${(err as Error).message}`,
      );
    } finally {
      await queryRunner.release();
    }
  }

  private async runReconciliation() {
    this.logger.log('Running payment reconciliation...');

    const stuckPayments = await this.paymentRepository.find({
      where: {
        status: PaymentStatus.PENDING,
        gatewayOrderId: Not(IsNull()),
        createdAt: LessThan(new Date(Date.now() - 10 * 60 * 1000)),
      },
      relations: { booking: true },
    });

    for (const payment of stuckPayments) {
      try {
        const gateway = await this.paymentGatewayFactory.getByType(
          payment.gateway,
        );
        const gatewayStatus = await gateway.getStatus(payment.gatewayOrderId);

        if (
          gatewayStatus.status === 'success' &&
          payment.status === PaymentStatus.PENDING
        ) {
          payment.status = PaymentStatus.SUCCESS;
          payment.transactionId =
            gatewayStatus.gatewayPaymentId || payment.transactionId;
          payment.gatewayResponse = JSON.stringify(gatewayStatus);
          await this.paymentRepository.save(payment);

          if (payment.purposeType === 'subscription') {
            const providerRec = await this.providerRepository.findOne({
              where: { id: payment.purposeId },
              relations: { user: true },
            });
            const planId = payment.metadata?.planId as string | undefined;
            if (providerRec && planId) {
              await this.platformFeesService.activateSubscriptionPayment(
                providerRec.id,
                providerRec.user?.id || payment.purposeId,
                payment.id,
                payment.amount,
                planId,
              );
            }
          } else if (payment.purposeType === 'membership') {
            const meta = payment.metadata as
              Record<string, unknown> | undefined;
            const planId = meta?.planId as string | undefined;
            const billingCycle =
              (meta?.billingCycle as 'monthly' | 'yearly') || 'monthly';
            if (planId) {
              await this.platformFeesService.activateMembershipPayment(
                payment.purposeId,
                payment.purposeId,
                payment.id,
                payment.amount,
                planId,
                billingCycle,
              );
            }
          } else if (payment.booking) {
            await this.creditProviderWallet(payment);
          }

          this.logger.log(`Reconciled payment ${payment.id} — activated`);
        } else if (gatewayStatus.status === 'failed') {
          payment.status = PaymentStatus.FAILED;
          payment.gatewayResponse = JSON.stringify(gatewayStatus);
          await this.paymentRepository.save(payment);
          this.logger.log(`Reconciled payment ${payment.id} — marked failed`);
        }
      } catch (err) {
        this.logger.warn(
          `Reconciliation failed for payment ${payment.id}: ${(err as Error).message}`,
        );
      }
    }
  }

  async createOrderForBooking(
    bookingId: string,
    userId: string,
    role: UserRole,
  ) {
    const booking = await this.bookingRepository.findOne({
      where: { id: bookingId },
      relations: {
        customer: { user: true },
        provider: { user: true },
      },
    });
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    if (role === UserRole.CUSTOMER && booking.customer.user.id !== userId) {
      throw new ForbiddenException('You can only pay for your own bookings');
    }
    if (booking.status !== BookingStatus.COMPLETED) {
      throw new BadRequestException('Booking must be completed before payment');
    }

    const existing = await this.paymentRepository.findOne({
      where: { booking: { id: bookingId }, status: PaymentStatus.SUCCESS },
    });
    if (existing) {
      throw new ConflictException('Booking already paid');
    }

    const gateway = await this.paymentGatewayFactory.getDefault();
    const gatewayType = gateway.getName() as PaymentGatewayType;

    if (gatewayType === PaymentGatewayType.CASH) {
      return this.createCashOrder(booking, gatewayType);
    }

    const order = await gateway.createOrder({
      amount: Math.round(Number(booking.totalAmount) * 100),
      currency: 'INR',
      bookingId: booking.id,
      customerPhone: booking.customer.user.phone,
    });

    const payment = this.paymentRepository.create({
      booking,
      method: PaymentMethod.ONLINE,
      status: PaymentStatus.PENDING,
      amount: Number(booking.totalAmount),
      gateway: gatewayType,
      gatewayOrderId: order.gatewayOrderId,
      transactionId: order.gatewayOrderId,
    });
    await this.paymentRepository.save(payment);

    return {
      gatewayOrderId: order.gatewayOrderId,
      keyId: order.keyId,
      amount: order.amount,
      currency: order.currency,
      paymentId: payment.id,
    };
  }

  async getPaymentStatus(paymentId: string, userId: string, role: UserRole) {
    const payment = await this.paymentRepository.findOne({
      where: { id: paymentId },
      relations: {
        booking: { customer: { user: true }, provider: { user: true } },
      },
    });
    if (!payment) {
      throw new NotFoundException('Payment not found');
    }
    if (role !== UserRole.ADMIN && payment.booking) {
      if (
        payment.booking.customer?.user?.id !== userId &&
        payment.booking.provider?.user?.id !== userId
      ) {
        throw new ForbiddenException('Access denied');
      }
    }

    if (payment.status !== PaymentStatus.PENDING || !payment.gatewayOrderId) {
      return {
        id: payment.id,
        status: payment.status,
        amount: payment.amount,
        method: payment.method,
        gateway: payment.gateway,
      };
    }

    try {
      const gateway = await this.paymentGatewayFactory.getByType(
        payment.gateway,
      );
      const gatewayStatus = await gateway.getStatus(payment.gatewayOrderId);

      if (
        gatewayStatus.status === 'success' &&
        payment.status === PaymentStatus.PENDING
      ) {
        payment.status = PaymentStatus.SUCCESS;
        payment.gatewayResponse = JSON.stringify(gatewayStatus);
        await this.paymentRepository.save(payment);
        await this.creditProviderWallet(payment);
      } else if (
        gatewayStatus.status === 'failed' &&
        payment.status === PaymentStatus.PENDING
      ) {
        payment.status = PaymentStatus.FAILED;
        payment.gatewayResponse = JSON.stringify(gatewayStatus);
        await this.paymentRepository.save(payment);
      }
    } catch (err) {
      this.logger.warn(
        `Failed to poll gateway for payment ${paymentId}: ${(err as Error).message}`,
      );
    }

    return {
      id: payment.id,
      status: payment.status,
      amount: payment.amount,
      method: payment.method,
      gateway: payment.gateway,
    };
  }

  async payCash(bookingId: string, userId: string, role: UserRole) {
    const booking = await this.bookingRepository.findOne({
      where: { id: bookingId },
      relations: { customer: { user: true } },
    });
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    if (role === UserRole.CUSTOMER && booking.customer.user.id !== userId) {
      throw new ForbiddenException('You can only pay for your own bookings');
    }
    if (booking.status !== BookingStatus.COMPLETED) {
      throw new BadRequestException('Booking must be completed before payment');
    }

    const existing = await this.paymentRepository.findOne({
      where: { booking: { id: bookingId }, status: PaymentStatus.SUCCESS },
    });
    if (existing) {
      throw new ConflictException('Booking already paid');
    }

    return this.createCashOrder(booking, PaymentGatewayType.CASH);
  }

  async markCashReceived(bookingId: string, userId: string, role: UserRole) {
    const booking = await this.bookingRepository.findOne({
      where: { id: bookingId },
      relations: { provider: { user: true } },
    });
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    if (role === UserRole.PROVIDER && booking.provider.user.id !== userId) {
      throw new ForbiddenException(
        'You can only mark cash received for your own bookings',
      );
    }

    const payment = await this.paymentRepository.findOne({
      where: { booking: { id: bookingId }, method: PaymentMethod.CASH },
    });
    if (!payment) {
      throw new NotFoundException('No cash payment found for this booking');
    }
    if (payment.status === PaymentStatus.SUCCESS) {
      throw new ConflictException('Cash already marked as received');
    }

    payment.status = PaymentStatus.SUCCESS;
    await this.paymentRepository.save(payment);
    await this.creditProviderWallet(payment);

    return { id: payment.id, status: payment.status };
  }

  async creditProviderWallet(payment: Payment) {
    if (!payment.booking) return;
    const booking = await this.bookingRepository.findOne({
      where: { id: payment.booking.id },
      relations: { provider: { user: true } },
    });
    if (!booking) return;

    const payoutReference = `booking_${booking.id}_payment_${payment.id}`;
    const commissionReference = `booking_${booking.id}_commission_${payment.id}`;
    const providerUserId = booking.provider.user.id;
    const providerAmount = Number(booking.providerAmount);

    // This can be reached concurrently from three paths:
    //   getPaymentStatus(), markCashReceived(), and reconcileStuckPayments()
    // (the last runs on every ECS task). The old code did an unsynchronised
    // read-modify-write on the wallet balance, so concurrent invocations both
    // read the same balance and both added the payout — double crediting the
    // provider. Everything below must happen in one transaction under a lock.
    await this.dataSource.transaction(async (manager) => {
      // Serialise on the payment row: it is unique per payment, so every
      // concurrent caller for this payment queues here.
      await manager.findOne(Payment, {
        where: { id: payment.id },
        lock: { mode: 'pessimistic_write' },
      });

      // Re-check idempotency INSIDE the transaction. Checking outside is a
      // TOCTOU race: two callers can both pass the check before either writes.
      const existingPayout = await manager.findOne(Transaction, {
        where: { reference: payoutReference },
      });
      if (existingPayout) {
        this.logger.debug(
          `Provider wallet already credited for payment ${payment.id}`,
        );
        return;
      }

      let wallet = await manager.findOne(Wallet, {
        where: { user: { id: providerUserId } },
        lock: { mode: 'pessimistic_write' },
      });
      if (!wallet) {
        wallet = manager.create(Wallet, {
          user: { id: providerUserId },
          balance: 0,
        });
        wallet = await manager.save(Wallet, wallet);
      }

      wallet.balance = Number(wallet.balance) + providerAmount;
      await manager.save(Wallet, wallet);

      const tx = manager.create(Transaction, {
        wallet,
        type: 'credit',
        amount: providerAmount,
        reference: payoutReference,
        description: `Payout for booking #${booking.id}`,
        source: TransactionSource.BOOKING_PAYOUT,
        balanceAfter: Number(wallet.balance),
      });
      await manager.save(Transaction, tx);

      const commissionAmount = Number(booking.commissionAmount);
      if (commissionAmount > 0) {
        const commissionTx = manager.create(Transaction, {
          wallet,
          type: 'debit',
          amount: commissionAmount,
          reference: commissionReference,
          description: `Commission owed for booking #${booking.id}`,
          source: TransactionSource.COMMISSION_OWED,
          balanceAfter: Number(wallet.balance),
        });
        await manager.save(Transaction, commissionTx);

        this.softBlockService
          .checkAndBlockForProvider(providerUserId)
          .catch((err) =>
            this.logger.warn(
              `Soft-block check failed: ${(err as Error).message}`,
            ),
          );
      }

      try {
        const gateway = payment.gateway || PaymentGatewayType.CASH;
        const gatewayAccount =
          gateway === PaymentGatewayType.RAZORPAY
            ? 'razorpay'
            : gateway === PaymentGatewayType.STRIPE
              ? 'stripe'
              : 'cash-on-hand';

        await this.accountsService.postEntry({
          accountCode: gatewayAccount,
          type: LedgerEntryType.CREDIT,
          amount: Number(payment.amount),
          reference: `payment_${payment.id}`,
          description: `Payment received for booking #${booking.id}`,
          bookingId: booking.id,
          paymentId: payment.id,
          providerId: providerUserId,
          customerId: booking.customer?.user?.id,
          metadata: { gateway, method: payment.method },
        });

        if (Number(booking.providerAmount) > 0) {
          await this.accountsService.postEntry({
            accountCode: 'payout',
            type: LedgerEntryType.DEBIT,
            amount: Number(booking.providerAmount),
            reference: `payout_${payment.id}`,
            description: `Provider payout for booking #${booking.id}`,
            bookingId: booking.id,
            paymentId: payment.id,
            providerId: providerUserId,
            metadata: { bookingId: booking.id },
          });
        }

        if (commissionAmount > 0) {
          await this.accountsService.postEntry({
            accountCode: 'commission',
            type: LedgerEntryType.CREDIT,
            amount: commissionAmount,
            reference: `commission_${booking.id}_${payment.id}`,
            description: `Platform commission for booking #${booking.id}`,
            bookingId: booking.id,
            paymentId: payment.id,
            providerId: providerUserId,
            metadata: {
              commissionType: booking.commissionWaived ? 'waived' : 'standard',
            },
          });

          if (!booking.commissionWaived) {
            await this.accountsService.postEntry({
              accountCode: 'platform-revenue',
              type: LedgerEntryType.CREDIT,
              amount: commissionAmount,
              reference: `revenue_${booking.id}_${payment.id}`,
              description: `Platform revenue - booking #${booking.id}`,
              bookingId: booking.id,
              paymentId: payment.id,
              providerId: providerUserId,
              metadata: { source: 'booking_commission' },
            });
          }
        }
      } catch (err) {
        this.logger.warn(
          `Ledger posting failed for payment ${payment.id}: ${(err as Error).message}`,
        );
      }
    });
  }

  private async createCashOrder(
    booking: Booking,
    gatewayType: PaymentGatewayType,
  ) {
    const payment = this.paymentRepository.create({
      booking,
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING,
      amount: Number(booking.totalAmount),
      gateway: gatewayType,
      gatewayOrderId: `cash_${booking.id}`,
    });
    await this.paymentRepository.save(payment);

    return {
      paymentId: payment.id,
      amount: payment.amount,
      method: 'cash',
      status: payment.status,
    };
  }
}
