import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadgesService, BadgeType } from './badges.service';
import { Provider } from '../users/entities/provider.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { BookingStatus } from '../common/enums/booking-status.enum';

type MockRepo = {
  findOne: jest.Mock;
  count: jest.Mock;
  find: jest.Mock;
};

describe('BadgesService', () => {
  let service: BadgesService;
  let providerRepo: MockRepo;
  let bookingRepo: MockRepo;

  beforeEach(async () => {
    providerRepo = { findOne: jest.fn(), count: jest.fn(), find: jest.fn() };
    bookingRepo = {
      findOne: jest.fn(),
      count: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BadgesService,
        { provide: getRepositoryToken(Provider), useValue: providerRepo },
        { provide: getRepositoryToken(Booking), useValue: bookingRepo },
      ],
    }).compile();

    service = module.get<BadgesService>(BadgesService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('calculateProviderBadges', () => {
    it('should return empty array when provider not found', async () => {
      providerRepo.findOne.mockResolvedValue(null);

      const result = await service.calculateProviderBadges('p1');
      expect(result).toEqual([]);
    });

    it('should return TOP_RATED badge for high-rated provider', async () => {
      providerRepo.findOne.mockResolvedValue({
        averageRating: 4.8,
        totalReviews: 25,
      });
      bookingRepo.count.mockResolvedValue(0);

      const result = await service.calculateProviderBadges('p1');
      expect(result).toContain(BadgeType.TOP_RATED);
    });

    it('should not return TOP_RATED for low reviews', async () => {
      providerRepo.findOne.mockResolvedValue({
        averageRating: 4.8,
        totalReviews: 5,
      });
      bookingRepo.count.mockResolvedValue(0);

      const result = await service.calculateProviderBadges('p1');
      expect(result).not.toContain(BadgeType.TOP_RATED);
    });

    it('should return EXPERIENCED badge for 50+ completed bookings', async () => {
      providerRepo.findOne.mockResolvedValue({
        averageRating: 4.0,
        totalReviews: 10,
      });
      bookingRepo.count
        .mockResolvedValueOnce(55) // completed bookings
        .mockResolvedValueOnce(55); // total bookings

      const result = await service.calculateProviderBadges('p1');
      expect(result).toContain(BadgeType.EXPERIENCED);
    });

    it('should return RELIABLE badge for 95%+ completion rate with 20+ bookings', async () => {
      providerRepo.findOne.mockResolvedValue({
        averageRating: 4.0,
        totalReviews: 10,
      });
      bookingRepo.count
        .mockResolvedValueOnce(30) // completed
        .mockResolvedValueOnce(30); // total

      const result = await service.calculateProviderBadges('p1');
      expect(result).toContain(BadgeType.RELIABLE);
    });

    function acceptedBooking(responseMinutes: number, accepted = true) {
      const createdAt = new Date('2026-12-01T10:00:00Z');
      return {
        createdAt,
        acceptedAt: accepted
          ? new Date(createdAt.getTime() + responseMinutes * 60_000)
          : null,
      };
    }

    it('returns FAST_RESPONDER when the average acceptance time is under 15 minutes', async () => {
      providerRepo.findOne.mockResolvedValue({ averageRating: 4.2, totalReviews: 10 });
      bookingRepo.count.mockResolvedValue(0);
      bookingRepo.find.mockResolvedValue([
        acceptedBooking(5),
        acceptedBooking(10),
        acceptedBooking(12),
        acceptedBooking(14),
        acceptedBooking(15),
      ]);

      const result = await service.calculateProviderBadges('p1');

      expect(result).toContain(BadgeType.FAST_RESPONDER);
    });

    it('does not return FAST_RESPONDER when the average is over 15 minutes', async () => {
      providerRepo.findOne.mockResolvedValue({ averageRating: 4.2, totalReviews: 10 });
      bookingRepo.count.mockResolvedValue(0);
      bookingRepo.find.mockResolvedValue([
        acceptedBooking(30),
        acceptedBooking(45),
        acceptedBooking(60),
        acceptedBooking(20),
        acceptedBooking(90),
      ]);

      const result = await service.calculateProviderBadges('p1');

      expect(result).not.toContain(BadgeType.FAST_RESPONDER);
    });

    it('does not return FAST_RESPONDER with fewer than 5 measured samples', async () => {
      providerRepo.findOne.mockResolvedValue({ averageRating: 4.9, totalReviews: 30 });
      bookingRepo.count.mockResolvedValue(0);
      bookingRepo.find.mockResolvedValue([acceptedBooking(1), acceptedBooking(2), acceptedBooking(3)]);

      const result = await service.calculateProviderBadges('p1');

      expect(result).not.toContain(BadgeType.FAST_RESPONDER);
    });

    it('ignores bookings that were never accepted', async () => {
      providerRepo.findOne.mockResolvedValue({ averageRating: 4.2, totalReviews: 10 });
      bookingRepo.count.mockResolvedValue(0);
      bookingRepo.find.mockResolvedValue([
        acceptedBooking(5),
        acceptedBooking(5),
        acceptedBooking(5, false),
        acceptedBooking(5, false),
        acceptedBooking(5, false),
      ]);

      const result = await service.calculateProviderBadges('p1');

      expect(result).not.toContain(BadgeType.FAST_RESPONDER);
    });

    it('queries only accepted-and-later bookings, most recent first', async () => {
      providerRepo.findOne.mockResolvedValue({ averageRating: 4.0, totalReviews: 5 });
      bookingRepo.count.mockResolvedValue(0);
      bookingRepo.find.mockResolvedValue([]);

      await service.calculateProviderBadges('p1');

      expect(bookingRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ order: { createdAt: 'DESC' }, take: 20 }),
      );
      expect(bookingRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            provider: { id: 'p1' },
            status: expect.anything(),
          }),
        }),
      );
    });
  });

  describe('getProviderWithBadges', () => {
    it('should return null when provider not found', async () => {
      providerRepo.findOne.mockResolvedValue(null);

      const result = await service.getProviderWithBadges('p1');
      expect(result).toBeNull();
    });

    it('should return provider with badges array', async () => {
      providerRepo.findOne.mockResolvedValue({
        id: 'p1',
        averageRating: 4.8,
        totalReviews: 25,
        user: { id: 'u1' },
      });
      bookingRepo.count.mockResolvedValue(0);

      const result = await service.getProviderWithBadges('p1');
      expect(result.id).toBe('p1');
      expect(result.badges).toBeDefined();
      expect(Array.isArray(result.badges)).toBe(true);
    });
  });

  describe('getBadgeMetadata', () => {
    it('should return 4 badge metadata entries', () => {
      const metadata = service.getBadgeMetadata();
      expect(metadata).toHaveLength(4);
      expect(metadata.map((m) => m.type)).toContain(BadgeType.TOP_RATED);
    });
  });
});
