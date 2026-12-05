import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SubscriptionCronService } from './subscription-cron.service';
import { ProviderSubscription } from './entities/provider-subscription.entity';
import { ProviderSubscriptionPlan } from './entities/provider-subscription-plan.entity';
import { CustomerMembership } from './entities/customer-membership.entity';
import { CustomerMembershipPlan } from './entities/customer-membership-plan.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { PushNotificationsService } from '../push-notifications/push-notifications.service';
import { UserRole } from '../common/enums/user-role.enum';

type MockRepo = {
  find: jest.Mock;
  update: jest.Mock;
  save: jest.Mock;
};

function makeRepoMock(): MockRepo {
  return {
    find: jest.fn().mockResolvedValue([]),
    update: jest.fn().mockResolvedValue({ affected: 0 }),
    save: jest.fn((x) => Promise.resolve(x)),
  };
}

describe('SubscriptionCronService', () => {
  let service: SubscriptionCronService;
  let subRepo: MockRepo;
  let memRepo: MockRepo;
  let notifications: { create: jest.Mock };
  let push: { sendToUser: jest.Mock };

  beforeEach(async () => {
    subRepo = makeRepoMock();
    memRepo = makeRepoMock();
    notifications = { create: jest.fn().mockResolvedValue({}) };
    push = { sendToUser: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriptionCronService,
        { provide: getRepositoryToken(ProviderSubscription), useValue: subRepo },
        { provide: getRepositoryToken(ProviderSubscriptionPlan), useValue: makeRepoMock() },
        { provide: getRepositoryToken(CustomerMembership), useValue: memRepo },
        { provide: getRepositoryToken(CustomerMembershipPlan), useValue: makeRepoMock() },
        { provide: NotificationsService, useValue: notifications },
        { provide: PushNotificationsService, useValue: push },
      ],
    }).compile();

    service = module.get<SubscriptionCronService>(SubscriptionCronService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('expireSubscriptions', () => {
    it('marks overdue subscriptions expired and notifies the provider', async () => {
      subRepo.find.mockResolvedValue([
        {
          id: 'sub-1',
          endDate: new Date(Date.now() - 1000),
          provider: { user: { id: 'user-1' } },
          plan: { id: 'plan-1', name: 'Gold' },
        },
      ]);

      const result = await service.expireSubscriptions();

      expect(subRepo.update).toHaveBeenCalledWith(
        { id: expect.anything() },
        expect.objectContaining({ status: 'expired' }),
      );
      expect(notifications.create).toHaveBeenCalledWith(
        'user-1',
        'Subscription expired',
        expect.stringContaining('Gold'),
        'subscription',
        expect.objectContaining({ subscriptionId: 'sub-1' }),
        UserRole.PROVIDER,
      );
      expect(result).toEqual({ expired: 1 });
    });

    it('does nothing when nothing is overdue', async () => {
      subRepo.find.mockResolvedValue([]);

      const result = await service.expireSubscriptions();

      expect(subRepo.update).not.toHaveBeenCalled();
      expect(notifications.create).not.toHaveBeenCalled();
      expect(result).toEqual({ expired: 0 });
    });

    it('still expires the row when notification delivery fails', async () => {
      subRepo.find.mockResolvedValue([
        {
          id: 'sub-2',
          provider: { user: { id: 'user-2' } },
          plan: { name: 'Silver' },
        },
      ]);
      notifications.create.mockRejectedValue(new Error('db down'));

      await expect(service.expireSubscriptions()).resolves.toEqual({ expired: 1 });
      expect(subRepo.update).toHaveBeenCalled();
    });
  });

  describe('expireMemberships', () => {
    it('marks overdue memberships expired and notifies the customer', async () => {
      memRepo.find.mockResolvedValue([
        {
          id: 'mem-1',
          customer: { id: 'cust-1' },
          plan: { name: 'Gold' },
        },
      ]);

      const result = await service.expireMemberships();

      expect(memRepo.update).toHaveBeenCalledWith(
        { id: expect.anything() },
        expect.objectContaining({ status: 'expired' }),
      );
      expect(notifications.create).toHaveBeenCalledWith(
        'cust-1',
        'Membership expired',
        expect.stringContaining('Gold'),
        'subscription',
        expect.objectContaining({ membershipId: 'mem-1' }),
        UserRole.CUSTOMER,
      );
      expect(result).toEqual({ expired: 1 });
    });
  });

  describe('sendSubscriptionRenewalReminders', () => {
    it('reminds the provider with the plan price and does not extend the plan', async () => {
      const endDate = new Date(Date.now() + 6 * 60 * 60 * 1000);
      subRepo.find.mockResolvedValue([
        {
          id: 'sub-1',
          endDate,
          autoRenew: true,
          provider: { user: { id: 'user-1' } },
          plan: { id: 'plan-1', name: 'Gold', price: '499.00' },
        },
      ]);

      const result = await service.sendSubscriptionRenewalReminders();

      expect(notifications.create).toHaveBeenCalledWith(
        'user-1',
        'Subscription expires soon',
        expect.stringContaining('₹499'),
        'subscription',
        expect.objectContaining({ subscriptionId: 'sub-1', amount: 499 }),
        UserRole.PROVIDER,
      );
      expect(subRepo.save).not.toHaveBeenCalled();
      expect(result).toEqual({ remindersSent: 1 });
    });

    it('skips subscriptions whose provider record is missing', async () => {
      subRepo.find.mockResolvedValue([
        { id: 'sub-2', provider: undefined, plan: { name: 'Gold', price: 100 } },
      ]);

      await service.sendSubscriptionRenewalReminders();

      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('handles an empty list', async () => {
      subRepo.find.mockResolvedValue([]);

      await expect(service.sendSubscriptionRenewalReminders()).resolves.toEqual({
        remindersSent: 0,
      });
    });
  });

  describe('sendMembershipRenewalReminders', () => {
    it('uses the monthly price for monthly memberships', async () => {
      memRepo.find.mockResolvedValue([
        {
          id: 'mem-1',
          billingCycle: 'monthly',
          customer: { id: 'cust-1' },
          plan: { name: 'Silver', monthlyPrice: '199.00', yearlyPrice: '1999.00' },
        },
      ]);

      await service.sendMembershipRenewalReminders();

      expect(notifications.create).toHaveBeenCalledWith(
        'cust-1',
        'Membership expires soon',
        expect.stringContaining('₹199'),
        'subscription',
        expect.objectContaining({ membershipId: 'mem-1', amount: 199 }),
        UserRole.CUSTOMER,
      );
    });

    it('uses the yearly price for yearly memberships', async () => {
      memRepo.find.mockResolvedValue([
        {
          id: 'mem-2',
          billingCycle: 'yearly',
          customer: { id: 'cust-2' },
          plan: { name: 'Gold', monthlyPrice: '299.00', yearlyPrice: '2999.00' },
        },
      ]);

      await service.sendMembershipRenewalReminders();

      expect(notifications.create).toHaveBeenCalledWith(
        'cust-2',
        'Membership expires soon',
        expect.stringContaining('₹2,999'),
        'subscription',
        expect.objectContaining({ amount: 2999 }),
        UserRole.CUSTOMER,
      );
    });
  });
});
