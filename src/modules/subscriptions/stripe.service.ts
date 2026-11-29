import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from 'src/configs/env.schema';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private readonly client: Stripe;
  private readonly webhookSecret: string;
  private readonly monthlyPriceId: string;
  private readonly trialDays: number;

  constructor(private readonly configService: ConfigService<Env>) {
    this.client = new Stripe(this.configService.getOrThrow<string>('STRIPE_SECRET_KEY'));
    this.webhookSecret = this.configService.getOrThrow<string>('STRIPE_WEBHOOK_SECRET');
    this.monthlyPriceId = this.configService.getOrThrow<string>('STRIPE_PRICE_ID_MONTHLY');
    this.trialDays = this.configService.getOrThrow<number>('STRIPE_TRIAL_DAYS');
  }

  get priceIdMonthly(): string {
    return this.monthlyPriceId;
  }

  get trialPeriodDays(): number {
    return this.trialDays;
  }

  constructEvent(payload: Buffer, signature: string): Stripe.Event {
    return Stripe.webhooks.constructEvent(payload, signature, this.webhookSecret);
  }

  async createCustomer(data: Stripe.CustomerCreateParams): Promise<Stripe.Customer> {
    return await this.client.customers.create(data);
  }

  async listCustomersByEmail(email: string): Promise<Stripe.Customer[]> {
    const result = await this.client.customers.list({ email, limit: 10 });
    return result.data;
  }

  async createCheckoutSession(
    data: Stripe.Checkout.SessionCreateParams,
    idempotencyKey?: string,
  ): Promise<Stripe.Checkout.Session> {
    return await this.client.checkout.sessions.create(data, idempotencyKey ? { idempotencyKey } : undefined);
  }

  async createBillingPortalSession(
    data: Stripe.BillingPortal.SessionCreateParams,
  ): Promise<Stripe.BillingPortal.Session> {
    return await this.client.billingPortal.sessions.create(data);
  }

  async retrieveSubscription(subscriptionId: string): Promise<Stripe.Subscription> {
    return await this.client.subscriptions.retrieve(subscriptionId);
  }
}
