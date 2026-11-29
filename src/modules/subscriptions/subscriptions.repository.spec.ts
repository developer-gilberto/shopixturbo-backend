import { InternalServerErrorException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from 'src/database/prisma.service';
import { Prisma } from 'src/generated/prisma/client';
import { SubscriptionStatus } from 'src/generated/prisma/enums';
import { SubscriptionsRepository } from './subscriptions.repository';

describe('SubscriptionsRepository', () => {
  let repository: SubscriptionsRepository;
  let prisma: {
    subscription: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      upsert: jest.Mock;
      update: jest.Mock;
    };
    stripeWebhookEvent: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      subscription: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
      },
      stripeWebhookEvent: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [SubscriptionsRepository, { provide: PrismaService, useValue: prisma }],
    }).compile();

    repository = module.get(SubscriptionsRepository);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('deve retornar null quando o usuário não possui assinatura', async () => {
    prisma.subscription.findUnique.mockResolvedValue(null);

    await expect(repository.getByUserId('user-1')).resolves.toBeNull();
    expect(prisma.subscription.findUnique).toHaveBeenCalledWith({ where: { user_id: 'user-1' } });
  });

  it('deve lançar InternalServerErrorException quando Prisma falha', async () => {
    prisma.subscription.findUnique.mockRejectedValue(new Error('db down'));

    await expect(repository.getByUserId('user-1')).rejects.toThrow(InternalServerErrorException);
  });

  it('deve ignorar eventos Stripe mais antigos que o último evento aplicado', async () => {
    const existing = {
      user_id: 'user-1',
      status: SubscriptionStatus.ACTIVE,
      last_event_created_at: new Date('2026-01-02T00:00:00.000Z'),
    };
    prisma.subscription.findUnique.mockResolvedValue(existing);

    const result = await repository.upsertFromStripe({
      user_id: 'user-1',
      stripe_customer_id: 'cus_123',
      stripe_subscription_id: 'sub_123',
      stripe_price_id: 'price_123',
      status: SubscriptionStatus.CANCELED,
      current_period_end: null,
      cancel_at_period_end: false,
      trial_end: null,
      event_created_at: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(result).toBe(existing);
    expect(prisma.subscription.upsert).not.toHaveBeenCalled();
  });

  it('deve aplicar eventos Stripe mais recentes', async () => {
    prisma.subscription.findUnique.mockResolvedValue(null);
    prisma.subscription.upsert.mockResolvedValue({ user_id: 'user-1', status: SubscriptionStatus.CANCELED });

    await repository.upsertFromStripe({
      user_id: 'user-1',
      stripe_customer_id: 'cus_123',
      stripe_subscription_id: 'sub_123',
      stripe_price_id: null,
      status: SubscriptionStatus.CANCELED,
      current_period_end: null,
      cancel_at_period_end: false,
      trial_end: null,
      event_created_at: new Date('2026-01-02T00:00:00.000Z'),
    });

    expect(prisma.subscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 'user-1' },
        create: expect.objectContaining({ status: SubscriptionStatus.CANCELED }),
        update: expect.objectContaining({ status: SubscriptionStatus.CANCELED }),
      }),
    );
  });

  it('deve registrar evento Stripe novo', async () => {
    prisma.stripeWebhookEvent.create.mockResolvedValue({ id: 'evt_123' });

    await expect(repository.tryRegisterEvent('evt_123', 'invoice.paid')).resolves.toBe(true);
  });

  it('deve retornar false para evento Stripe duplicado', async () => {
    prisma.stripeWebhookEvent.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '7.5.0',
      }),
    );

    await expect(repository.tryRegisterEvent('evt_123', 'invoice.paid')).resolves.toBe(false);
  });
});
