import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Payment } from '../payments/entities/payment.entity';
import { Wallet } from '../payments/entities/wallet.entity';
import { Transaction } from '../payments/entities/transaction.entity';
import { PaymentGatewayFactory } from '../payments/gateways/payment-gateway.factory';
import { PaymentStatus } from '../common/enums/payment-status.enum';
import { TransactionSource } from '../common/enums/transaction-source.enum';
import { AdminRefundDto } from '../payments/dto/admin-refund.dto';

@Injectable()
export class AdminRefundsService {
  private readonly logger = new Logger(AdminRefundsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(Wallet)
    private readonly walletRepository: Repository<Wallet>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly paymentGatewayFactory: PaymentGatewayFactory,
    private readonly dataSource: DataSource,
  ) {}

  async processRefund(dto: AdminRefundDto) {
    const payment = await this.paymentRepository.findOne({
      where: { id: dto.paymentId },
      relations: {
        booking: { customer: { user: true }, provider: { user: true } },
      },
    });
    if (!payment) {
      throw new NotFoundException('Payment not found');
    }
    if (payment.status !== PaymentStatus.SUCCESS) {
      throw new BadRequestException('Only successful payments can be refunded');
    }

    // Validate EVERYTHING before mutating anything. The previous order saved
    // status=REFUNDED first and only then hit this guard, which permanently
    // marked payments as refunded while returning no money at all.
    if (!payment.booking) {
      throw new BadRequestException(
        'Refunds are only supported for booking payments',
      );
    }

    const refundAmount = dto.amount ?? Number(payment.amount);
    if (refundAmount <= 0) {
      throw new BadRequestException('Refund amount must be positive');
    }
    if (refundAmount > Number(payment.amount)) {
      throw new BadRequestException(
        'Refund amount cannot exceed payment amount',
      );
    }

    const customerUserId = payment.booking.customer.user.id;
    const refundReference = `refund_${payment.id}`;

    return this.dataSource.transaction(async (manager) => {
      // Serialize concurrent refund attempts for the same payment.
      const lockedPayment = await manager.findOne(Payment, {
        where: { id: payment.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedPayment) {
        throw new NotFoundException('Payment not found');
      }
      if (lockedPayment.status !== PaymentStatus.SUCCESS) {
        throw new ConflictException(
          'Payment is no longer eligible for refund (already refunded or status changed)',
        );
      }

      // Idempotency: never refund the same payment twice.
      const existingRefund = await manager.findOne(Transaction, {
        where: { reference: refundReference },
      });
      if (existingRefund) {
        this.logger.warn(
          `Duplicate refund attempt blocked for payment ${payment.id}`,
        );
        return {
          refundId: existingRefund.id,
          paymentId: payment.id,
          amount: Number(existingRefund.amount),
          status: 'already_processed',
        };
      }

      // The gateway refund MUST succeed before we credit anyone. Crediting on
      // failure meant the platform silently paid for refunds that never
      // happened at the gateway. A failure here throws, rolling back the
      // transaction so no wallet credit and no status change are persisted.
      if (lockedPayment.gateway && lockedPayment.transactionId) {
        try {
          const gateway = await this.paymentGatewayFactory.getByType(
            lockedPayment.gateway,
          );
          const refundResult = await gateway.refund({
            gatewayPaymentId: lockedPayment.transactionId,
            amount: Math.round(refundAmount * 100),
            reason: dto.reason || 'admin initiated refund',
          });
          this.logger.log(
            `Gateway refund processed: ${refundResult.refundId}`,
          );
        } catch (err) {
          this.logger.error(
            `Gateway refund failed for payment ${payment.id} — aborting, no wallet credit issued: ${(err as Error).message}`,
          );
          throw new InternalServerErrorException(
            `Gateway refund failed, so no refund was recorded. Payment ${payment.id} is unchanged. ${(err as Error).message}`,
          );
        }
      }

      lockedPayment.status = PaymentStatus.REFUNDED;
      await manager.save(lockedPayment);

      let wallet = await manager.findOne(Wallet, {
        where: { user: { id: customerUserId } },
        lock: { mode: 'pessimistic_write' },
      });
      if (!wallet) {
        wallet = manager.create(Wallet, {
          user: { id: customerUserId },
          balance: 0,
        });
      }
      wallet.balance = Number(wallet.balance) + refundAmount;
      await manager.save(wallet);

      const tx = manager.create(Transaction, {
        wallet,
        type: 'credit',
        amount: refundAmount,
        reference: refundReference,
        description: dto.reason || `Refund for payment ${payment.id}`,
        source: TransactionSource.REFUND,
        balanceAfter: Number(wallet.balance),
      });
      await manager.save(tx);

      return {
        refundId: tx.id,
        paymentId: payment.id,
        amount: refundAmount,
        status: 'processed',
      };
    });
  }
}
