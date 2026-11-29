import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { SubscriptionStatus } from 'src/generated/prisma/enums';
import Stripe from 'stripe';
import { UsersService } from '../users/users.service';
import { StripeService } from './stripe.service';
import { SubscriptionsRepository } from './subscriptions.repository';
import { SubscriptionsService } from './subscriptions.service';

function subscriptionFixture(overrides: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id: 'sub_123',
    object: 'subscription',
    customer: 'cus_123',
    status: 'active',
    cancel_at_period_end: false,
    metadata: { user_id: 'user-1' },
    items: {
      object: 'list',
      data: [
        {
          current_period_end: 1_800_000_000,
          price: { id: 'price_mock_monthly' },
        },
      ],
    },
    trial_end: 1_790_000_000,
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function eventFixture(type: string, object: unknown, created = 1_760_000_000): Stripe.Event {
  return {
    id: 'evt_123',
    type,
    created,
    data: { object },
  } as unknown as Stripe.Event;
}

describe('SubscriptionsService', () => {
  let service: SubscriptionsService;
  let repository: {
    getByUserId: jest.Mock;
    getByStripeSubscriptionId: jest.Mock;
    getByStripeCustomerId: jest.Mock;
    saveCustomer: jest.Mock;
    saveCheckoutSession: jest.Mock;
    associateCheckout: jest.Mock;
    upsertFromStripe: jest.Mock;
    tryRegisterEvent: jest.Mock;
    isEventProcessed: jest.Mock;
    markEventProcessed: jest.Mock;
  };
  let stripeService: {
    priceIdMonthly: string;
    trialPeriodDays: number;
    constructEvent: jest.Mock;
    createCustomer: jest.Mock;
    listCustomersByEmail: jest.Mock;
    createCheckoutSession: jest.Mock;
    createBillingPortalSession: jest.Mock;
    retrieveSubscription: jest.Mock;
  };
  let usersService: { getById: jest.Mock };
  let configService: { getOrThrow: jest.Mock };

  beforeEach(async () => {
    repository = {
      getByUserId: jest.fn().mockResolvedValue(null),
      getByStripeSubscriptionId: jest.fn().mockResolvedValue(null),
      getByStripeCustomerId: jest.fn().mockResolvedValue(null),
      saveCustomer: jest.fn().mockResolvedValue(undefined),
      saveCheckoutSession: jest.fn().mockResolvedValue(undefined),
      associateCheckout: jest.fn().mockResolvedValue(undefined),
      upsertFromStripe: jest.fn().mockResolvedValue(undefined),
      tryRegisterEvent: jest.fn().mockResolvedValue(true),
      isEventProcessed: jest.fn().mockResolvedValue(false),
      markEventProcessed: jest.fn().mockResolvedValue(undefined),
    };
    stripeService = {
      priceIdMonthly: 'price_mock_monthly',
      trialPeriodDays: 7,
      constructEvent: jest.fn(),
      createCustomer: jest.fn().mockResolvedValue({ id: 'cus_new' }),
      listCustomersByEmail: jest.fn().mockResolvedValue([]),
      createCheckoutSession: jest
        .fn()
        .mockResolvedValue({ id: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123' }),
      createBillingPortalSession: jest.fn().mockResolvedValue({ url: 'https://billing.stripe.com/p/session_test_123' }),
      retrieveSubscription: jest.fn().mockResolvedValue(subscriptionFixture()),
    };
    usersService = {
      getById: jest.fn().mockResolvedValue({ id: 'user-1', name: 'Teste', email: 'teste@example.com' }),
    };
    configService = {
      getOrThrow: jest.fn((key: string) => (key === 'FRONTEND_URL' ? 'http://localhost:3000/' : undefined)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriptionsService,
        { provide: SubscriptionsRepository, useValue: repository },
        { provide: StripeService, useValue: stripeService },
        { provide: UsersService, useValue: usersService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get(SubscriptionsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getByUserId', () => {
    it('deve retornar NONE quando o usuário não possui assinatura', async () => {
      const result = await service.getByUserId('user-1');

      expect(result).toEqual({
        status: 'NONE',
        plan: null,
        current_period_end: null,
        cancel_at_period_end: false,
        trial_end: null,
      });
    });

    it('deve converter datas e status da assinatura existente', async () => {
      repository.getByUserId.mockResolvedValue({
        status: SubscriptionStatus.TRIALING,
        stripe_price_id: 'price_mock_monthly',
        current_period_end: new Date('2026-12-28T12:00:00.000Z'),
        cancel_at_period_end: true,
        trial_end: new Date('2026-12-05T12:00:00.000Z'),
      });

      const result = await service.getByUserId('user-1');

      expect(result).toEqual({
        status: 'TRIALING',
        plan: 'monthly',
        current_period_end: '2026-12-28T12:00:00.000Z',
        cancel_at_period_end: true,
        trial_end: '2026-12-05T12:00:00.000Z',
      });
    });
  });

  describe('createCheckoutSession', () => {
    it('deve bloquear nova sessão quando já existe assinatura ativa', async () => {
      repository.getByUserId.mockResolvedValue({ status: SubscriptionStatus.ACTIVE });

      await expect(service.createCheckoutSession('user-1')).rejects.toThrow(ConflictException);
      expect(stripeService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it('deve criar checkout mensal com 7 dias de teste e URL de retorno ao dashboard', async () => {
      const result = await service.createCheckoutSession('user-1', 'd290f1ee-6c54-4b01-90e6-d701748f0851');

      expect(result).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' });
      expect(usersService.getById).toHaveBeenCalledWith('user-1');
      expect(stripeService.createCustomer).toHaveBeenCalledWith({
        email: 'teste@example.com',
        name: 'Teste',
        metadata: { user_id: 'user-1' },
      });
      expect(repository.saveCustomer).toHaveBeenCalledWith('user-1', 'cus_new');
      expect(stripeService.createCheckoutSession).toHaveBeenCalledWith(
        {
          mode: 'subscription',
          customer: 'cus_new',
          client_reference_id: 'user-1',
          line_items: [{ price: 'price_mock_monthly', quantity: 1 }],
          subscription_data: {
            trial_period_days: 7,
            metadata: { user_id: 'user-1' },
          },
          allow_promotion_codes: true,
          success_url: 'http://localhost:3000/dashboard?checkout=success&session_id={CHECKOUT_SESSION_ID}',
          cancel_url: 'http://localhost:3000/dashboard?checkout=canceled',
        },
        'd290f1ee-6c54-4b01-90e6-d701748f0851',
      );
      expect(repository.saveCheckoutSession).toHaveBeenCalledWith('user-1', 'cs_test_123');
    });

    it('deve omitir trial_period_days quando STRIPE_TRIAL_DAYS é 0', async () => {
      stripeService.trialPeriodDays = 0;

      await service.createCheckoutSession('user-1');

      expect(stripeService.createCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({
          subscription_data: { metadata: { user_id: 'user-1' } },
        }),
        undefined,
      );
    });

    it('deve bloquear portal quando o usuário ainda não possui customer', async () => {
      await expect(service.createPortalSession('user-1')).rejects.toThrow(BadRequestException);
      expect(stripeService.createBillingPortalSession).not.toHaveBeenCalled();
    });
  });

  describe('handleWebhook', () => {
    it('deve rejeitar assinatura inválida', async () => {
      stripeService.constructEvent.mockImplementation(() => {
        throw new Error('invalid signature');
      });

      await expect(service.handleWebhook(Buffer.from('{}'), 'invalid')).rejects.toThrow(BadRequestException);
      expect(repository.tryRegisterEvent).not.toHaveBeenCalled();
    });

    it('deve ignorar evento já processado', async () => {
      stripeService.constructEvent.mockReturnValue(
        eventFixture('customer.subscription.updated', subscriptionFixture()),
      );
      repository.tryRegisterEvent.mockResolvedValue(false);
      repository.isEventProcessed.mockResolvedValue(true);

      const result = await service.handleWebhook(Buffer.from('{}'), 'valid');

      expect(result).toEqual({ received: true, duplicate: true });
      expect(repository.upsertFromStripe).not.toHaveBeenCalled();
    });

    it('deve reprocessar evento registrado que falhou na primeira tentativa', async () => {
      stripeService.constructEvent.mockReturnValue(
        eventFixture('customer.subscription.updated', subscriptionFixture({ status: 'active' })),
      );
      repository.tryRegisterEvent.mockResolvedValue(false);
      repository.isEventProcessed.mockResolvedValue(false);

      const result = await service.handleWebhook(Buffer.from('{}'), 'valid');

      expect(result).toEqual({ received: true, duplicate: false });
      expect(repository.upsertFromStripe).toHaveBeenCalled();
      expect(repository.markEventProcessed).toHaveBeenCalledWith('evt_123');
    });

    it('deve sincronizar status, período e trial quando a assinatura é atualizada', async () => {
      stripeService.constructEvent.mockReturnValue(
        eventFixture(
          'customer.subscription.updated',
          subscriptionFixture({ status: 'trialing', cancel_at_period_end: true }),
        ),
      );

      const result = await service.handleWebhook(Buffer.from('{}'), 'valid');

      expect(result).toEqual({ received: true, duplicate: false });
      expect(repository.upsertFromStripe).toHaveBeenCalledWith({
        user_id: 'user-1',
        stripe_customer_id: 'cus_123',
        stripe_subscription_id: 'sub_123',
        stripe_price_id: 'price_mock_monthly',
        status: SubscriptionStatus.TRIALING,
        current_period_end: new Date(1_800_000_000 * 1000),
        cancel_at_period_end: true,
        trial_end: new Date(1_790_000_000 * 1000),
        event_created_at: new Date(1_760_000_000 * 1000),
      });
      expect(repository.markEventProcessed).toHaveBeenCalledWith('evt_123');
    });

    it('deve associar checkout concluído e sincronizar a assinatura', async () => {
      stripeService.constructEvent.mockReturnValue(
        eventFixture('checkout.session.completed', {
          id: 'cs_test_123',
          client_reference_id: 'user-1',
          customer: 'cus_123',
          subscription: 'sub_123',
          metadata: { user_id: 'user-1' },
        }),
      );

      await service.handleWebhook(Buffer.from('{}'), 'valid');

      expect(repository.associateCheckout).toHaveBeenCalledWith({
        user_id: 'user-1',
        stripe_customer_id: 'cus_123',
        stripe_checkout_session_id: 'cs_test_123',
        stripe_subscription_id: 'sub_123',
        event_created_at: new Date(1_760_000_000 * 1000),
      });
      expect(stripeService.retrieveSubscription).toHaveBeenCalledWith('sub_123');
      expect(repository.upsertFromStripe).toHaveBeenCalled();
    });
  });
});
