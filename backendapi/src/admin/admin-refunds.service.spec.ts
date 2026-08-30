import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { AdminRefundsService } from './admin-refunds.service';
import { Payment } from '../payments/entities/payment.entity';
import { Wallet } from '../payments/entities/wallet.entity';
import { Transaction } from '../payments/entities/transaction.entity';
import { PaymentGatewayFactory } from '../payments/gateways/payment-gateway.factory';
import { PaymentStatus } from '../common/enums/payment-status.enum';
import { PaymentGatewayType } from '../common/enums/payment-gateway-type.enum';

describe('AdminRefundsService', () => {
  let service: AdminRefundsService;
  let paymentRepo: jest.Mocked<Repository<Payment>>;
  const mockPaymentSave = jest.fn();

  // Rows as the transaction callback will see them.
  const state: {
    lockedPayment: Partial<Payment> | null;
    existingRefundTx: Partial<Transaction> | null;
    wallet: Partial<Wallet> | null;
  } = { lockedPayment: null, existingRefundTx: null, wallet: null };

  const manager = {
    findOne: jest.fn(async (entity: unknown) => {
      if (entity === Payment) return state.lockedPayment;
      if (entity === Transaction) return state.existingRefundTx;
      if (entity === Wallet) return state.wallet;
      return null;
    }),
    save: jest.fn(async (row: unknown) => row),
    create: jest.fn((_e: unknown, data: unknown) => ({ ...(data as object) })),
  };

  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };

  const successfulPayment = (overrides: Partial<Payment> = {}) =>
    ({
      id: 'pay-1',
      status: PaymentStatus.SUCCESS,
      amount: 500,
      gateway: PaymentGatewayType.RAZORPAY,
      transactionId: 'tx_gateway',
      booking: {
        customer: { user: { id: 'cust-user' } },
        provider: { user: { id: 'prov-user' } },
      },
      ...overrides,
    }) as Payment;

  beforeEach(async () => {
    jest.clearAllMocks();
    state.lockedPayment = null;
    state.existingRefundTx = null;
    state.wallet = null;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminRefundsService,
        {
          provide: getRepositoryToken(Payment),
          useValue: { findOne: jest.fn(), save: mockPaymentSave },
        },
        {
          provide: getRepositoryToken(Wallet),
          useValue: { findOne: jest.fn(), create: jest.fn(), save: jest.fn() },
        },
        {
          provide: getRepositoryToken(Transaction),
          useValue: { create: jest.fn(), save: jest.fn() },
        },
        {
          provide: PaymentGatewayFactory,
          useValue: { getByType: jest.fn() },
        },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get(AdminRefundsService);
    paymentRepo = module.get(getRepositoryToken(Payment));
  });

  const gatewayFactory = () =>
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    (service as unknown as { paymentGatewayFactory: { getByType: jest.Mock } })
      .paymentGatewayFactory;

  describe('processRefund', () => {
    it('throws NotFoundException when payment not found', async () => {
      paymentRepo.findOne.mockResolvedValue(null);
      await expect(
        service.processRefund({ paymentId: 'pay-1' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException when payment not successful', async () => {
      paymentRepo.findOne.mockResolvedValue(
        successfulPayment({ status: PaymentStatus.PENDING }),
      );
      await expect(
        service.processRefund({ paymentId: 'pay-1' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a non-booking payment BEFORE mutating status', async () => {
      // Regression guard: the old code saved status=REFUNDED first and only
      // then threw, permanently stranding the payment as refunded with no money
      // returned to anyone.
      paymentRepo.findOne.mockResolvedValue(
        successfulPayment({ booking: undefined }),
      );

      await expect(
        service.processRefund({ paymentId: 'pay-1' }),
      ).rejects.toThrow(BadRequestException);

      expect(mockPaymentSave).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('processes refund and credits customer wallet', async () => {
      paymentRepo.findOne.mockResolvedValue(successfulPayment());
      state.lockedPayment = successfulPayment();
      state.wallet = { balance: 0 };

      gatewayFactory()
        .getByType.mockResolvedValue({
          refund: jest.fn().mockResolvedValue({ refundId: 'rf_1' }),
        });

      const result = await service.processRefund({ paymentId: 'pay-1' });

      expect(result.status).toBe('processed');
      expect(manager.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: PaymentStatus.REFUNDED }),
      );
    });

    it('does NOT credit the wallet when the gateway refund fails', async () => {
      // Regression guard: the old code swallowed the gateway error and credited
      // the wallet anyway, so the platform paid for refunds that never happened.
      paymentRepo.findOne.mockResolvedValue(successfulPayment());
      state.lockedPayment = successfulPayment();
      state.wallet = { balance: 0 };

      gatewayFactory()
        .getByType.mockResolvedValue({
          refund: jest.fn().mockRejectedValue(new Error('gateway 502')),
        });

      await expect(
        service.processRefund({ paymentId: 'pay-1' }),
      ).rejects.toThrow(/Gateway refund failed/);

      // No wallet credit and no status change may be persisted.
      expect(manager.save).not.toHaveBeenCalled();
      expect(mockPaymentSave).not.toHaveBeenCalled();
    });

    it('returns already_processed instead of double-refunding', async () => {
      paymentRepo.findOne.mockResolvedValue(successfulPayment());
      state.lockedPayment = successfulPayment();
      state.existingRefundTx = { id: 'tx-existing', amount: 500 };

      const result = await service.processRefund({ paymentId: 'pay-1' });

      expect(result.status).toBe('already_processed');
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('rejects a concurrent refund when the row was refunded after load', async () => {
      paymentRepo.findOne.mockResolvedValue(successfulPayment());
      state.lockedPayment = successfulPayment({ status: PaymentStatus.REFUNDED });

      await expect(
        service.processRefund({ paymentId: 'pay-1' }),
      ).rejects.toThrow(/no longer eligible for refund/);
    });

    it('rejects a refund larger than the original payment', async () => {
      paymentRepo.findOne.mockResolvedValue(successfulPayment());
      await expect(
        service.processRefund({ paymentId: 'pay-1', amount: 9999 }),
      ).rejects.toThrow(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });
  });
});
