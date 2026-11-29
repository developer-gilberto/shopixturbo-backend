import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from 'src/configs/env.schema';
import { SubscriptionStatus } from 'src/generated/prisma/enums';
import Stripe from 'stripe';
import { UsersService } from '../users/users.service';
import { StripeService } from './stripe.service';
import { CheckoutSessionResponseDTO, PortalSessionResponseDTO, WebhookResponseDTO } from './subscriptions.dto';
import { SubscriptionsRepository } from './subscriptions.repository';
import { SubscriptionSummary } from './subscriptions.type';

const STRIPE_STATUS_TO_LOCAL_STATUS: Record<string, SubscriptionStatus> = {
  incomplete: SubscriptionStatus.INCOMPLETE,
  incomplete_expired: SubscriptionStatus.INCOMPLETE_EXPIRED,
  trialing: SubscriptionStatus.TRIALING,
  active: SubscriptionStatus.ACTIVE,
  past_due: SubscriptionStatus.PAST_DUE,
  canceled: SubscriptionStatus.CANCELED,
  unpaid: SubscriptionStatus.UNPAID,
  paused: SubscriptionStatus.PAUSED,
};

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly repository: SubscriptionsRepository,
    private readonly stripeService: StripeService,
    private readonly usersService: UsersService,
    private readonly configService: ConfigService<Env>,
  ) {}

  async getByUserId(userId: string): Promise<SubscriptionSummary> {
    const subscription = await this.repository.getByUserId(userId);

    if (!subscription) {
      return {
        status: 'NONE',
        plan: null,
        current_period_end: null,
        cancel_at_period_end: false,
        trial_end: null,
      };
    }

    return {
      status: subscription.status,
      plan: subscription.stripe_price_id ? 'monthly' : null,
      current_period_end: subscription.current_period_end?.toISOString() ?? null,
      cancel_at_period_end: subscription.cancel_at_period_end,
      trial_end: subscription.trial_end?.toISOString() ?? null,
    };
  }

  async createCheckoutSession(userId: string, idempotencyKey?: string): Promise<CheckoutSessionResponseDTO> {
    const current = await this.repository.getByUserId(userId);

    if (current?.status === SubscriptionStatus.ACTIVE || current?.status === SubscriptionStatus.TRIALING) {
      throw new ConflictException('O usuário já possui uma assinatura ativa.');
    }

    try {
      const stripeCustomerId = await this.ensureStripeCustomer(userId, current?.stripe_customer_id ?? null);
      const frontendUrl = this.configService.getOrThrow<string>('FRONTEND_URL').replace(/\/$/, '');
      const subscriptionData: Stripe.Checkout.SessionCreateParams.SubscriptionData = {
        metadata: { user_id: userId },
      };

      // Stripe exige no mínimo 1 dia de trial. Com 0, o campo é omitido e a
      // cobrança começa imediatamente (útil para testes locais).
      if (this.stripeService.trialPeriodDays > 0) {
        subscriptionData.trial_period_days = this.stripeService.trialPeriodDays;
      }

      const session = await this.stripeService.createCheckoutSession(
        {
          mode: 'subscription',
          customer: stripeCustomerId,
          client_reference_id: userId,
          line_items: [{ price: this.stripeService.priceIdMonthly, quantity: 1 }],
          subscription_data: subscriptionData,
          allow_promotion_codes: true,
          success_url: `${frontendUrl}/dashboard?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${frontendUrl}/dashboard?checkout=canceled`,
        },
        idempotencyKey,
      );

      if (!session.url) {
        throw new BadGatewayException('O Stripe não retornou a URL do pagamento.');
      }

      await this.repository.saveCheckoutSession(userId, session.id);

      return { url: session.url };
    } catch (err) {
      this.rethrowAsBadGateway(err, 'Não foi possível iniciar o pagamento.');
    }
  }

  async createPortalSession(userId: string): Promise<PortalSessionResponseDTO> {
    const current = await this.repository.getByUserId(userId);

    if (!current?.stripe_customer_id) {
      throw new BadRequestException('O usuário ainda não possui uma assinatura Stripe.');
    }

    try {
      const frontendUrl = this.configService.getOrThrow<string>('FRONTEND_URL').replace(/\/$/, '');
      const session = await this.stripeService.createBillingPortalSession({
        customer: current.stripe_customer_id,
        return_url: `${frontendUrl}/dashboard`,
      });

      return { url: session.url };
    } catch (err) {
      this.rethrowAsBadGateway(err, 'Não foi possível abrir o gerenciamento da assinatura.');
    }
  }

  async handleWebhook(payload: Buffer, signature: string): Promise<WebhookResponseDTO> {
    let event: Stripe.Event;

    try {
      event = this.stripeService.constructEvent(payload, signature);
    } catch {
      this.logger.warn('Webhook Stripe com assinatura inválida recebido.');
      throw new BadRequestException('Assinatura do webhook inválida.');
    }

    const registered = await this.repository.tryRegisterEvent(event.id, event.type);

    if (!registered) {
      const processed = await this.repository.isEventProcessed(event.id);

      if (processed) {
        return { received: true, duplicate: true };
      }

      this.logger.warn(`Evento Stripe "${event.id}" será reprocessado após falha anterior.`);
    }

    try {
      await this.processEvent(event);
      await this.repository.markEventProcessed(event.id);
      return { received: true, duplicate: false };
    } catch (err) {
      if (err instanceof HttpException) throw err;

      this.logger.error(`Falha ao processar evento Stripe "${event.id}" (${event.type}) \n`, err);
      throw new InternalServerErrorException('Falha ao processar o evento de pagamento.');
    }
  }

  private async ensureStripeCustomer(userId: string, stripeCustomerId: string | null): Promise<string> {
    if (stripeCustomerId) return stripeCustomerId;

    const user = await this.usersService.getById(userId);
    const customers = await this.stripeService.listCustomersByEmail(user.email);
    const existingCustomer =
      customers.find((customer) => customer.metadata?.user_id === userId) ??
      customers.find((customer) => !customer.metadata?.user_id);

    const customer = existingCustomer
      ? existingCustomer
      : await this.stripeService.createCustomer({
          email: user.email,
          name: user.name,
          metadata: { user_id: userId },
        });

    await this.repository.saveCustomer(userId, customer.id);
    return customer.id;
  }

  private async processEvent(event: Stripe.Event): Promise<void> {
    const eventCreatedAt = new Date(event.created * 1000);

    switch (event.type) {
      case 'checkout.session.completed':
        await this.handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, eventCreatedAt);
        break;
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await this.applySubscription(event.data.object as Stripe.Subscription, eventCreatedAt);
        break;
      case 'invoice.paid':
      case 'invoice.payment_failed':
      case 'invoice.payment_action_required':
        await this.handleInvoice(event.data.object as Stripe.Invoice, eventCreatedAt);
        break;
      case 'charge.refunded':
      case 'charge.dispute.created':
        this.logger.log(
          `Evento "${event.type}" recebido. O status da assinatura é definido pelos eventos de subscription/invoice.`,
        );
        break;
      default:
        this.logger.log(`Evento Stripe "${event.type}" recebido e registrado sem alteração de status.`);
    }
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session, eventCreatedAt: Date): Promise<void> {
    const userId = session.client_reference_id ?? session.metadata?.user_id ?? null;
    const stripeCustomerId = this.extractId(session.customer);
    const stripeSubscriptionId = this.extractId(session.subscription);

    if (!userId || !stripeCustomerId) {
      this.logger.warn(`Checkout "${session.id}" sem user_id ou customer; não foi possível associar a assinatura.`);
      return;
    }

    await this.repository.associateCheckout({
      user_id: userId,
      stripe_customer_id: stripeCustomerId,
      stripe_checkout_session_id: session.id,
      stripe_subscription_id: stripeSubscriptionId,
      event_created_at: eventCreatedAt,
    });

    if (stripeSubscriptionId) {
      const subscription = await this.stripeService.retrieveSubscription(stripeSubscriptionId);
      await this.applySubscription(subscription, eventCreatedAt);
    }
  }

  private async handleInvoice(invoice: Stripe.Invoice, eventCreatedAt: Date): Promise<void> {
    const stripeSubscriptionId = this.extractId(invoice.parent?.subscription_details?.subscription);

    if (!stripeSubscriptionId) {
      this.logger.warn(`Invoice "${invoice.id}" sem subscription associada.`);
      return;
    }

    const subscription = await this.stripeService.retrieveSubscription(stripeSubscriptionId);
    await this.applySubscription(subscription, eventCreatedAt);
  }

  private async applySubscription(subscription: Stripe.Subscription, eventCreatedAt: Date): Promise<void> {
    const stripeCustomerId = this.extractId(subscription.customer);
    const currentBySubscription = await this.repository.getByStripeSubscriptionId(subscription.id);
    const currentByCustomer = stripeCustomerId ? await this.repository.getByStripeCustomerId(stripeCustomerId) : null;
    const current = currentBySubscription ?? currentByCustomer;
    const userId = subscription.metadata?.user_id ?? current?.user_id;

    if (!userId || !stripeCustomerId) {
      this.logger.warn(`Assinatura "${subscription.id}" sem user_id ou customer; não foi possível sincronizar.`);
      return;
    }

    const item = subscription.items.data[0];

    await this.repository.upsertFromStripe({
      user_id: userId,
      stripe_customer_id: stripeCustomerId,
      stripe_subscription_id: subscription.id,
      stripe_price_id: item?.price.id ?? null,
      status: STRIPE_STATUS_TO_LOCAL_STATUS[subscription.status] ?? SubscriptionStatus.INCOMPLETE,
      current_period_end: item?.current_period_end ? new Date(item.current_period_end * 1000) : null,
      cancel_at_period_end: subscription.cancel_at_period_end,
      trial_end: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
      event_created_at: eventCreatedAt,
    });
  }

  private extractId(value: string | { id: string } | null | undefined): string | null {
    if (!value) return null;
    return typeof value === 'string' ? value : value.id;
  }

  private rethrowAsBadGateway(err: unknown, message: string): never {
    if (err instanceof HttpException) throw err;

    this.logger.error(`${message} \n`, err);
    throw new BadGatewayException(message);
  }
}
