import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { PaymentsService } from './payments.service';
import { Payment } from './entities/payment.entity';
import { Wallet } from './entities/wallet.entity';
import { Transaction } from './entities/transaction.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { PaymentGatewayFactory } from './gateways/payment-gateway.factory';
import { PaymentGatewayType } from '../common/enums/payment-gateway-type.enum';
import { PaymentMethod } from '../common/enums/payment-method.enum';
import { PaymentStatus } from '../common/enums/payment-status.enum';
import { BookingStatus } from '../common/enums/booking-status.enum';
import { UserRole } from '../common/enums/user-role.enum';
import { PaymentGateway } from './gateways/payment-gateway.interface';
import { SoftBlockService } from './soft-block.service';
import { Provider } from '../users/entities/provider.entity';
import { ProviderSubscription } from '../platform-fees/entities/provider-subscription.entity';
import { ProviderSubscriptionPlan } from '../platform-fees/entities/provider-subscription-plan.entity';
import { PlatformFeeConfig } from '../platform-fees/entities/platform-fee-config.entity';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';
import { CustomerMembership } from '../platform-fees/entities/customer-membership.entity';
import { CustomerMembershipPlan } from '../platform-fees/entities/customer-membership-plan.entity';
import { AccountsService } from '../accounts/accounts.service';

interface CreateOrderResult {
  gatewayOrderId: string;
  keyId: string;
  amount: number;
  currency: string;
  paymentId: string;
}

interface CashOrderResult {
  paymentId: string;
  amount: number;
  method: string;
  status: PaymentStatus;
}

const mockCreateOrder = jest.fn();
const mockGateway: jest.Mocked<PaymentGateway> = {
  getName: jest.fn().mockReturnValue(PaymentGatewayType.RAZORPAY),
  createOrder: mockCreateOrder,
  getStatus: jest.fn(),
  verifyWebhookSignature: jest.fn(),
  parseWebhookEvent: jest.fn(),
  refund: jest.fn(),
};

describe('PaymentsService', () => {
  let service: PaymentsService;
  let paymentRepo: jest.Mocked<Repository<Payment>>;
  let bookingRepo: jest.Mocked<Repository<Booking>>;
  let walletRepo: jest.Mocked<Repository<Wallet>>;
  let txRepo: jest.Mocked<Repository<Transaction>>;
  let factory: jest.Mocked<PaymentGatewayFactory>;
  let providerRepo: jest.Mocked<Repository<Provider>>;
  let platformFeesService: jest.Mocked<PlatformFeesService>;
  const mockPaymentSave = jest.fn();
  const mockWalletSave = jest.fn();

  // Rows as the transaction callback will see them.
  const txState: {
    lockedPayment: Partial<Payment> | null;
    existingTx: Partial<Transaction> | null;
    wallet: Partial<Wallet> | null;
  } = { lockedPayment: null, existingTx: null, wallet: null };

  const manager = {
    findOne: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };

  const queryRunner = {
    connect: jest.fn(),
    query: jest.fn(),
    release: jest.fn(),
  };

  const resetMocks = () => {
    jest.clearAllMocks();
    txState.lockedPayment = null;
    txState.existingTx = null;
    txState.wallet = null;
    manager.findOne.mockImplementation(async (entity: unknown) => {
      if (entity === Payment) return txState.lockedPayment;
      if (entity === Transaction) return txState.existingTx;
      if (entity === Wallet) return txState.wallet;
      return null;
    });
    manager.save.mockImplementation(
      async (_e: unknown, row?: unknown) => (row ?? {}) as never,
    );
    manager.create.mockImplementation((_e: unknown, data: unknown) => ({
      ...(data as object),
    }));
    queryRunner.query.mockImplementation(async () => [{ acquired: true }]);
  };

  beforeEach(async () => {
    resetMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        {
          provide: getRepositoryToken(Payment),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            create: jest.fn(),
            save: mockPaymentSave,
          },
        },
        {
          provide: getRepositoryToken(Booking),
          useValue: {
            findOne: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Wallet),
          useValue: {
            findOne: jest.fn(),
            create: jest.fn(),
            save: mockWalletSave,
          },
        },
        {
          provide: getRepositoryToken(Transaction),
          useValue: {
            findOne: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
          },
        },
        {
          provide: PaymentGatewayFactory,
          useValue: {
            getDefault: jest.fn(),
            getByType: jest.fn(),
          },
        },
        {
          provide: DataSource,
          useValue: {
            transaction: jest.fn((cb: (m: typeof manager) => unknown) =>
              cb(manager),
            ),
            createQueryRunner: jest.fn(() => queryRunner),
          },
        },
        {
          provide: SoftBlockService,
          useValue: {
            checkAndBlockForProvider: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Provider),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(ProviderSubscription),
          useValue: { findOne: jest.fn(), update: jest.fn(), create: jest.fn(), save: jest.fn() },
        },
        {
          provide: getRepositoryToken(ProviderSubscriptionPlan),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(PlatformFeeConfig),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(CustomerMembership),
          useValue: { findOne: jest.fn(), update: jest.fn(), create: jest.fn(), save: jest.fn() },
        },
        {
          provide: getRepositoryToken(CustomerMembershipPlan),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: PlatformFeesService,
          useValue: {
            assignSubscription: jest.fn(),
            activateSubscriptionPayment: jest.fn(),
            assignCustomerMembership: jest.fn(),
            activateMembershipPayment: jest.fn(),
          },
        },
        {
          provide: AccountsService,
          useValue: {
            postEntry: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get(PaymentsService);
    paymentRepo = module.get(getRepositoryToken(Payment));
    bookingRepo = module.get(getRepositoryToken(Booking));
    walletRepo = module.get(getRepositoryToken(Wallet));
    txRepo = module.get(getRepositoryToken(Transaction));
    factory = module.get(PaymentGatewayFactory);
    providerRepo = module.get(getRepositoryToken(Provider));
    platformFeesService = module.get(PlatformFeesService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('createOrderForBooking', () => {
    const userId = 'user-1';
    const bookingId = 'booking-1';
    const mockBooking = {
      id: bookingId,
      status: BookingStatus.COMPLETED,
      totalAmount: 500,
      customer: { user: { id: userId, phone: '9999999999' } },
      provider: { user: { id: 'provider-user' } },
    };

    it('throws NotFoundException when booking not found', async () => {
      bookingRepo.findOne.mockResolvedValue(null);
      await expect(
        service.createOrderForBooking(bookingId, userId, UserRole.CUSTOMER),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when wrong customer', async () => {
      bookingRepo.findOne.mockResolvedValue(mockBooking as unknown as Booking);
      await expect(
        service.createOrderForBooking(
          bookingId,
          'wrong-user',
          UserRole.CUSTOMER,
        ),
      ).rejects.toThrow('You can only pay for your own bookings');
    });

    it('throws BadRequestException when booking not completed', async () => {
      bookingRepo.findOne.mockResolvedValue({
        ...mockBooking,
        status: BookingStatus.WORKING,
      } as unknown as Booking);
      await expect(
        service.createOrderForBooking(bookingId, userId, UserRole.CUSTOMER),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException when already paid', async () => {
      bookingRepo.findOne.mockResolvedValue(mockBooking as unknown as Booking);
      paymentRepo.findOne.mockResolvedValue({
        id: 'pay-1',
        status: PaymentStatus.SUCCESS,
      } as unknown as Payment);
      await expect(
        service.createOrderForBooking(bookingId, userId, UserRole.CUSTOMER),
      ).rejects.toThrow(ConflictException);
    });

    it('creates online payment order via gateway', async () => {
      bookingRepo.findOne.mockResolvedValue(mockBooking as unknown as Booking);
      paymentRepo.findOne.mockResolvedValue(null);
      factory.getDefault.mockResolvedValue(mockGateway);
      mockGateway.createOrder.mockResolvedValue({
        gatewayOrderId: 'order_abc123',
        keyId: 'rzp_test_key',
        amount: 50000,
        currency: 'INR',
      });
      paymentRepo.create.mockReturnValue({
        id: 'pay-new',
      } as unknown as Payment);
      paymentRepo.save.mockResolvedValue({
        id: 'pay-new',
      } as unknown as Payment);

      const result = (await service.createOrderForBooking(
        bookingId,
        userId,
        UserRole.CUSTOMER,
      )) as CreateOrderResult;

      expect(mockCreateOrder).toHaveBeenCalledWith({
        amount: 50000,
        currency: 'INR',
        bookingId,
        customerPhone: '9999999999',
      });
      expect(result.gatewayOrderId).toBe('order_abc123');
      expect(result.paymentId).toBe('pay-new');
    });

    it('creates cash order when default gateway is cash', async () => {
      const cashGateway: jest.Mocked<PaymentGateway> = {
        getName: jest.fn().mockReturnValue(PaymentGatewayType.CASH),
        createOrder: jest.fn(),
        getStatus: jest.fn(),
        verifyWebhookSignature: jest.fn(),
        parseWebhookEvent: jest.fn(),
        refund: jest.fn(),
      };
      bookingRepo.findOne.mockResolvedValue(mockBooking as unknown as Booking);
      paymentRepo.findOne.mockResolvedValue(null);
      factory.getDefault.mockResolvedValue(cashGateway);
      paymentRepo.create.mockReturnValue({
        id: 'pay-cash',
      } as unknown as Payment);

      const result = (await service.createOrderForBooking(
        bookingId,
        userId,
        UserRole.CUSTOMER,
      )) as CashOrderResult;

      expect(result.method).toBe('cash');
      expect(result.paymentId).toBe('pay-cash');
    });
  });

  describe('getPaymentStatus', () => {
    const userId = 'user-1';
    const paymentId = 'pay-1';

    it('throws NotFoundException when payment not found', async () => {
      paymentRepo.findOne.mockResolvedValue(null);
      await expect(
        service.getPaymentStatus(paymentId, userId, UserRole.CUSTOMER),
      ).rejects.toThrow(NotFoundException);
    });

    it('returns cached status when payment is not pending', async () => {
      paymentRepo.findOne.mockResolvedValue({
        id: paymentId,
        status: PaymentStatus.SUCCESS,
        amount: 500,
        method: PaymentMethod.CASH,
        gateway: PaymentGatewayType.CASH,
        booking: {
          customer: { user: { id: userId } },
          provider: { user: { id: 'p-user' } },
        },
      } as unknown as Payment);

      const result = await service.getPaymentStatus(
        paymentId,
        userId,
        UserRole.CUSTOMER,
      );
      expect(result.status).toBe(PaymentStatus.SUCCESS);
    });

    it('polls gateway for pending payments and updates on success', async () => {
      paymentRepo.findOne.mockResolvedValue({
        id: paymentId,
        status: PaymentStatus.PENDING,
        amount: 500,
        method: PaymentMethod.ONLINE,
        gateway: PaymentGatewayType.RAZORPAY,
        gatewayOrderId: 'order_abc',
        booking: {
          customer: { user: { id: userId } },
          provider: { user: { id: 'p-user' } },
        },
      } as unknown as Payment);
      factory.getByType.mockResolvedValue(mockGateway);
      mockGateway.getStatus.mockResolvedValue({
        status: 'success',
        gatewayPaymentId: 'pay_xyz',
        gatewayOrderId: 'order_abc',
        amount: 50000,
      });

      const result = await service.getPaymentStatus(
        paymentId,
        userId,
        UserRole.CUSTOMER,
      );

      expect(mockPaymentSave).toHaveBeenCalledWith(
        expect.objectContaining({ status: PaymentStatus.SUCCESS }),
      );
      expect(result.status).toBe(PaymentStatus.SUCCESS);
    });
  });

  describe('payCash', () => {
    it('creates cash payment record', async () => {
      const userId = 'user-1';
      bookingRepo.findOne.mockResolvedValue({
        id: 'booking-1',
        status: BookingStatus.COMPLETED,
        totalAmount: 500,
        customer: { user: { id: userId } },
      } as unknown as Booking);
      paymentRepo.findOne.mockResolvedValue(null);
      paymentRepo.create.mockReturnValue({
        id: 'pay-cash',
      } as unknown as Payment);

      const result = await service.payCash(
        'booking-1',
        userId,
        UserRole.CUSTOMER,
      );

      expect(result.method).toBe('cash');
      expect(result.paymentId).toBe('pay-cash');
    });
  });

  describe('markCashReceived', () => {
    it('marks cash payment as success and credits wallet', async () => {
      const providerUserId = 'prov-user';
      bookingRepo.findOne.mockResolvedValue({
        id: 'booking-1',
        provider: { user: { id: providerUserId } },
        providerAmount: 400,
      } as unknown as Booking);
      paymentRepo.findOne.mockResolvedValue({
        id: 'pay-cash',
        status: PaymentStatus.PENDING,
        method: PaymentMethod.CASH,
        booking: { id: 'booking-1' },
      } as unknown as Payment);
      walletRepo.findOne.mockResolvedValue(null);
      walletRepo.create.mockReturnValue({
        balance: 0,
        user: { id: providerUserId },
      } as unknown as Wallet);
      walletRepo.save.mockResolvedValue({} as unknown as Wallet);
      txRepo.create.mockReturnValue({} as unknown as Transaction);

      const result = await service.markCashReceived(
        'booking-1',
        providerUserId,
        UserRole.PROVIDER,
      );

      expect(result.status).toBe(PaymentStatus.SUCCESS);
      // The credit now happens inside the payout transaction, via the
      // transaction manager rather than the repository directly.
      expect(manager.save).toHaveBeenCalledWith(
        Wallet,
        expect.objectContaining({ balance: 400 }),
      );
    });

    it('does not credit the wallet twice for the same payment', async () => {
      // Regression guard: concurrent creditProviderWallet() calls must not both
      // add the payout. The idempotency check now runs inside the transaction.
      const providerUserId = 'prov-user';
      bookingRepo.findOne.mockResolvedValue({
        id: 'booking-1',
        provider: { user: { id: providerUserId } },
        providerAmount: 400,
      } as unknown as Booking);
      txState.lockedPayment = { id: 'pay-cash' } as Partial<Payment>;
      txState.existingTx = {
        id: 'tx-existing',
        reference: 'booking_booking-1_payment_pay-cash',
      } as Partial<Transaction>;

      await service.creditProviderWallet({
        id: 'pay-cash',
        booking: { id: 'booking-1' },
      } as unknown as Payment);

      const walletSaves = manager.save.mock.calls.filter(
        (call) => call[0] === Wallet,
      );
      expect(walletSaves).toHaveLength(0);
    });
  });

  describe('reconcileStuckPayments', () => {
    const basePayment = () => ({
      id: 'pay-1',
      status: PaymentStatus.PENDING,
      gateway: PaymentGatewayType.RAZORPAY,
      gatewayOrderId: 'order-1',
      purposeType: 'booking',
      purposeId: 'prov-1',
      amount: 100,
      metadata: {},
    });

    it('marks a successful gateway payment as SUCCESS and saves it', async () => {
      (paymentRepo.find as jest.Mock).mockResolvedValue([basePayment()]);
      (factory.getByType as jest.Mock).mockReturnValue(mockGateway);
      (mockGateway.getStatus as jest.Mock).mockResolvedValue({
        status: 'success',
        gatewayPaymentId: 'pay_gw_1',
      });

      await service.reconcileStuckPayments();

      expect(paymentRepo.find).toHaveBeenCalled();
      expect(mockPaymentSave).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'pay-1',
          status: PaymentStatus.SUCCESS,
          transactionId: 'pay_gw_1',
        }),
      );
      // booking-purpose payments don't activate subscriptions/memberships
      expect(platformFeesService.activateSubscriptionPayment).not.toHaveBeenCalled();
      expect(platformFeesService.activateMembershipPayment).not.toHaveBeenCalled();
    });

    it('marks a failed gateway payment as FAILED', async () => {
      (paymentRepo.find as jest.Mock).mockResolvedValue([basePayment()]);
      (factory.getByType as jest.Mock).mockReturnValue(mockGateway);
      (mockGateway.getStatus as jest.Mock).mockResolvedValue({ status: 'failed' });

      await service.reconcileStuckPayments();

      expect(mockPaymentSave).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'pay-1', status: PaymentStatus.FAILED }),
      );
    });

    it('does nothing when there are no stuck payments', async () => {
      (paymentRepo.find as jest.Mock).mockResolvedValue([]);

      await service.reconcileStuckPayments();

      expect(factory.getByType).not.toHaveBeenCalled();
      expect(mockPaymentSave).not.toHaveBeenCalled();
    });

    it('activates a subscription payment via platformFeesService on success', async () => {
      const subPayment = {
        ...basePayment(),
        id: 'pay-sub',
        purposeType: 'subscription',
        metadata: { planId: 'plan-1' },
      };
      (paymentRepo.find as jest.Mock).mockResolvedValue([subPayment]);
      (factory.getByType as jest.Mock).mockReturnValue(mockGateway);
      (mockGateway.getStatus as jest.Mock).mockResolvedValue({ status: 'success' });
      (providerRepo.findOne as jest.Mock).mockResolvedValue({
        id: 'prov-1',
        user: { id: 'user-1' },
      });

      await service.reconcileStuckPayments();

      expect(platformFeesService.activateSubscriptionPayment).toHaveBeenCalledWith(
        'prov-1',
        'user-1',
        'pay-sub',
        100,
        'plan-1',
      );
    });
  });
});
