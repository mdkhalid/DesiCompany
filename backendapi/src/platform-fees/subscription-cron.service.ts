import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, Between, In } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { ProviderSubscription } from './entities/provider-subscription.entity';
import { ProviderSubscriptionPlan } from './entities/provider-subscription-plan.entity';
import { CustomerMembership } from './entities/customer-membership.entity';
import { CustomerMembershipPlan } from './entities/customer-membership-plan.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { PushNotificationsService } from '../push-notifications/push-notifications.service';
import { UserRole } from '../common/enums/user-role.enum';

/**
 * Subscription lifecycle.
 *
 * There is no stored payment mandate, so plans cannot be charged
 * automatically. Renewals are therefore reminder-driven: a day before expiry
 * the user is notified to pay again, and the plan is expired once the end date
 * passes. Plans are never extended without a payment.
 */
@Injectable()
export class SubscriptionCronService {
  private readonly logger = new Logger(SubscriptionCronService.name);

  constructor(
    @InjectRepository(ProviderSubscription)
    private readonly subscriptionRepository: Repository<ProviderSubscription>,
    @InjectRepository(ProviderSubscriptionPlan)
    private readonly planRepository: Repository<ProviderSubscriptionPlan>,
    @InjectRepository(CustomerMembership)
    private readonly membershipRepository: Repository<CustomerMembership>,
    @InjectRepository(CustomerMembershipPlan)
    private readonly membershipPlanRepository: Repository<CustomerMembershipPlan>,
    private readonly notificationsService: NotificationsService,
    private readonly pushNotificationsService: PushNotificationsService,
  ) {}

  @Cron('0 0 * * *')
  async expireSubscriptions() {
    this.logger.log('Expiring subscriptions past end date...');
    const now = new Date();

    const due = await this.subscriptionRepository.find({
      where: { status: 'active', endDate: LessThan(now) },
      relations: { provider: { user: true }, plan: true },
    });

    if (due.length === 0) {
      return { expired: 0 };
    }

    await this.subscriptionRepository.update(
      { id: In(due.map((sub) => sub.id)) },
      { status: 'expired', cancelledAt: now },
    );

    for (const sub of due) {
      await this.notify(
        sub.provider?.user?.id,
        'Subscription expired',
        `Your ${sub.plan?.name ?? 'provider'} subscription has expired. Renew it to restore your plan benefits.`,
        { subscriptionId: sub.id, planId: sub.plan?.id },
        UserRole.PROVIDER,
      );
    }

    this.logger.log(`Expired ${due.length} subscription(s)`);
    return { expired: due.length };
  }

  @Cron('0 1 * * *')
  async expireMemberships() {
    this.logger.log('Expiring memberships past end date...');
    const now = new Date();

    const due = await this.membershipRepository.find({
      where: { status: 'active', endDate: LessThan(now) },
      relations: { customer: true, plan: true },
    });

    if (due.length === 0) {
      return { expired: 0 };
    }

    await this.membershipRepository.update(
      { id: In(due.map((mem) => mem.id)) },
      { status: 'expired', cancelledAt: now },
    );

    for (const mem of due) {
      await this.notify(
        mem.customer?.id,
        'Membership expired',
        `Your ${mem.plan?.name ?? 'membership'} plan has expired, so member benefits are no longer active. Renew to continue saving on every booking.`,
        { membershipId: mem.id, planId: mem.plan?.id },
        UserRole.CUSTOMER,
      );
    }

    this.logger.log(`Expired ${due.length} membership(s)`);
    return { expired: due.length };
  }

  @Cron('0 6 * * *')
  async sendSubscriptionRenewalReminders() {
    this.logger.log('Sending subscription renewal reminders...');
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const dueSubs = await this.subscriptionRepository.find({
      where: {
        status: 'active',
        autoRenew: true,
        endDate: Between(now, tomorrow),
      },
      relations: { provider: { user: true }, plan: true },
    });

    for (const sub of dueSubs) {
      const planName = sub.plan?.name ?? 'your';
      const price = Number(sub.plan?.price ?? 0);
      const endDate = sub.endDate ? new Date(sub.endDate) : null;

      await this.notify(
        sub.provider?.user?.id,
        'Subscription expires soon',
        `${planName} subscription ends${endDate ? ` on ${endDate.toLocaleDateString('en-IN')}` : ' tomorrow'}. Renew for ₹${price.toLocaleString('en-IN')} to keep your plan benefits without interruption.`,
        { subscriptionId: sub.id, planId: sub.plan?.id, amount: price },
        UserRole.PROVIDER,
      );
    }

    return { remindersSent: dueSubs.length };
  }

  @Cron('0 7 * * *')
  async sendMembershipRenewalReminders() {
    this.logger.log('Sending membership renewal reminders...');
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const dueMems = await this.membershipRepository.find({
      where: {
        status: 'active',
        autoRenew: true,
        endDate: Between(now, tomorrow),
      },
      relations: { customer: true, plan: true },
    });

    for (const mem of dueMems) {
      const yearly = mem.billingCycle === 'yearly';
      const price = Number(
        yearly
          ? (mem.plan?.yearlyPrice ?? mem.plan?.monthlyPrice ?? 0)
          : (mem.plan?.monthlyPrice ?? 0),
      );
      const endDate = mem.endDate ? new Date(mem.endDate) : null;

      await this.notify(
        mem.customer?.id,
        'Membership expires soon',
        `${mem.plan?.name ?? 'Your membership'} plan ends${endDate ? ` on ${endDate.toLocaleDateString('en-IN')}` : ' tomorrow'}. Renew for ₹${price.toLocaleString('en-IN')} to keep your member benefits.`,
        { membershipId: mem.id, planId: mem.plan?.id, amount: price },
        UserRole.CUSTOMER,
      );
    }

    return { remindersSent: dueMems.length };
  }

  private async notify(
    userId: string | undefined,
    title: string,
    message: string,
    metadata: Record<string, unknown>,
    role: UserRole,
  ): Promise<void> {
    if (!userId) return;

    try {
      await this.notificationsService.create(
        userId,
        title,
        message,
        'subscription',
        metadata,
        role,
      );
    } catch (err) {
      this.logger.warn(
        `Failed to store subscription notification for ${userId}: ${(err as Error).message}`,
      );
    }

    this.pushNotificationsService
      .sendToUser(userId, title, message, { type: 'subscription', ...metadata })
      .catch(() => {});
  }
}
