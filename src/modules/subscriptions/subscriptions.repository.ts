import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { PrismaService } from 'src/database/prisma.service';
import { Prisma } from 'src/generated/prisma/client';
import { SubscriptionStatus } from 'src/generated/prisma/enums';
import { AssociateCheckoutInput, UpsertSubscriptionInput } from './subscriptions.type';

@Injectable()
export class SubscriptionsRepository {
  private readonly logger = new Logger(SubscriptionsRepository.name);

  constructor(private readonly prismaClient: PrismaService) {}

  async getByUserId(userId: string) {
    try {
      return await this.prismaClient.subscription.findUnique({ where: { user_id: userId } });
    } catch (err) {
      this.logger.error(`Prisma: falha ao buscar assinatura do usuário "${userId}" \n`, err);
      throw new InternalServerErrorException('Falha ao buscar a assinatura.');
    }
  }

  async getByStripeCustomerId(stripeCustomerId: string) {
    try {
      return await this.prismaClient.subscription.findFirst({ where: { stripe_customer_id: stripeCustomerId } });
    } catch (err) {
      this.logger.error(`Prisma: falha ao buscar assinatura do cliente "${stripeCustomerId}" \n`, err);
      throw new InternalServerErrorException('Falha ao buscar a assinatura.');
    }
  }

  async getByStripeSubscriptionId(stripeSubscriptionId: string) {
    try {
      return await this.prismaClient.subscription.findUnique({
        where: { stripe_subscription_id: stripeSubscriptionId },
      });
    } catch (err) {
      this.logger.error(`Prisma: falha ao buscar assinatura "${stripeSubscriptionId}" \n`, err);
      throw new InternalServerErrorException('Falha ao buscar a assinatura.');
    }
  }

  async saveCustomer(userId: string, stripeCustomerId: string) {
    try {
      return await this.prismaClient.subscription.upsert({
        where: { user_id: userId },
        create: { user_id: userId, stripe_customer_id: stripeCustomerId },
        update: { stripe_customer_id: stripeCustomerId },
      });
    } catch (err) {
      this.logger.error(`Prisma: falha ao salvar cliente Stripe do usuário "${userId}" \n`, err);
      throw new InternalServerErrorException('Falha ao salvar o cliente de pagamento.');
    }
  }

  async saveCheckoutSession(userId: string, stripeCheckoutSessionId: string) {
    try {
      return await this.prismaClient.subscription.update({
        where: { user_id: userId },
        data: { stripe_checkout_session_id: stripeCheckoutSessionId },
      });
    } catch (err) {
      this.logger.error(`Prisma: falha ao salvar sessão de checkout do usuário "${userId}" \n`, err);
      throw new InternalServerErrorException('Falha ao salvar a sessão de pagamento.');
    }
  }

  async associateCheckout(input: AssociateCheckoutInput) {
    try {
      const existing = await this.prismaClient.subscription.findUnique({ where: { user_id: input.user_id } });

      if (existing?.last_event_created_at && input.event_created_at < existing.last_event_created_at) {
        return existing;
      }

      return await this.prismaClient.subscription.upsert({
        where: { user_id: input.user_id },
        create: {
          user_id: input.user_id,
          stripe_customer_id: input.stripe_customer_id,
          stripe_checkout_session_id: input.stripe_checkout_session_id,
          stripe_subscription_id: input.stripe_subscription_id,
          status: SubscriptionStatus.INCOMPLETE,
          last_event_created_at: input.event_created_at,
        },
        update: {
          stripe_customer_id: input.stripe_customer_id,
          stripe_checkout_session_id: input.stripe_checkout_session_id,
          stripe_subscription_id: input.stripe_subscription_id,
          last_event_created_at: input.event_created_at,
        },
      });
    } catch (err) {
      this.logger.error(`Prisma: falha ao associar checkout do usuário "${input.user_id}" \n`, err);
      throw new InternalServerErrorException('Falha ao associar o pagamento à assinatura.');
    }
  }

  async upsertFromStripe(input: UpsertSubscriptionInput) {
    try {
      const existing =
        (await this.prismaClient.subscription.findUnique({
          where: { stripe_subscription_id: input.stripe_subscription_id },
        })) ?? (await this.prismaClient.subscription.findUnique({ where: { user_id: input.user_id } }));

      if (existing?.last_event_created_at && input.event_created_at < existing.last_event_created_at) {
        return existing;
      }

      const userId = existing?.user_id ?? input.user_id;

      return await this.prismaClient.subscription.upsert({
        where: { user_id: userId },
        create: {
          user_id: userId,
          stripe_customer_id: input.stripe_customer_id,
          stripe_subscription_id: input.stripe_subscription_id,
          stripe_price_id: input.stripe_price_id,
          status: input.status,
          current_period_end: input.current_period_end,
          cancel_at_period_end: input.cancel_at_period_end,
          trial_end: input.trial_end,
          last_event_created_at: input.event_created_at,
        },
        update: {
          stripe_customer_id: input.stripe_customer_id,
          stripe_subscription_id: input.stripe_subscription_id,
          stripe_price_id: input.stripe_price_id,
          status: input.status,
          current_period_end: input.current_period_end,
          cancel_at_period_end: input.cancel_at_period_end,
          trial_end: input.trial_end,
          last_event_created_at: input.event_created_at,
        },
      });
    } catch (err) {
      this.logger.error(`Prisma: falha ao sincronizar assinatura "${input.stripe_subscription_id}" \n`, err);
      throw new InternalServerErrorException('Falha ao sincronizar a assinatura.');
    }
  }

  async tryRegisterEvent(eventId: string, eventType: string): Promise<boolean> {
    try {
      await this.prismaClient.stripeWebhookEvent.create({
        data: { id: eventId, type: eventType },
      });
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return false;
      }

      this.logger.error(`Prisma: falha ao registrar evento Stripe "${eventId}" \n`, err);
      throw new InternalServerErrorException('Falha ao registrar o evento de pagamento.');
    }
  }

  async isEventProcessed(eventId: string): Promise<boolean> {
    try {
      const event = await this.prismaClient.stripeWebhookEvent.findUnique({
        where: { id: eventId },
        select: { processed: true },
      });
      return event?.processed ?? false;
    } catch (err) {
      this.logger.error(`Prisma: falha ao consultar evento Stripe "${eventId}" \n`, err);
      throw new InternalServerErrorException('Falha ao consultar o evento de pagamento.');
    }
  }

  async markEventProcessed(eventId: string): Promise<void> {
    try {
      await this.prismaClient.stripeWebhookEvent.update({
        where: { id: eventId },
        data: { processed: true, processed_at: new Date() },
      });
    } catch (err) {
      this.logger.error(`Prisma: falha ao marcar evento Stripe "${eventId}" como processado \n`, err);
      throw new InternalServerErrorException('Falha ao concluir o evento de pagamento.');
    }
  }
}
