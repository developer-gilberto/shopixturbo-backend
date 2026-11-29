import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { SUBSCRIPTION_API_STATUSES } from './subscriptions.type';

export class CreateCheckoutSessionDTO {
  @ApiPropertyOptional({
    description: 'Chave de idempotência gerada pelo cliente para evitar sessões duplicadas em retries',
    example: 'd290f1ee-6c54-4b01-90e6-d701748f0851',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  idempotency_key?: string;
}

export class SubscriptionResponseDTO {
  @ApiProperty({
    description: 'Status atual da assinatura',
    enum: SUBSCRIPTION_API_STATUSES,
    example: 'TRIALING',
  })
  status: string;

  @ApiProperty({
    description: 'Plano contratado',
    enum: ['monthly'],
    example: 'monthly',
    nullable: true,
  })
  plan: 'monthly' | null;

  @ApiProperty({
    description: 'Fim do período atual em ISO 8601',
    example: '2026-12-28T12:00:00.000Z',
    format: 'date-time',
    nullable: true,
  })
  current_period_end: string | null;

  @ApiProperty({
    description: 'Indica que o cancelamento foi agendado para o fim do período',
    example: false,
  })
  cancel_at_period_end: boolean;

  @ApiProperty({
    description: 'Fim do período de teste gratuito em ISO 8601',
    example: '2026-12-05T12:00:00.000Z',
    format: 'date-time',
    nullable: true,
  })
  trial_end: string | null;
}

export class CheckoutSessionResponseDTO {
  @ApiProperty({
    description: 'URL hospedada pelo Stripe para conclusão do pagamento',
    example: 'https://checkout.stripe.com/c/pay/cs_test_123',
  })
  url: string;
}

export class PortalSessionResponseDTO {
  @ApiProperty({
    description: 'URL do Customer Portal do Stripe',
    example: 'https://billing.stripe.com/p/session_test_123',
  })
  url: string;
}

export class WebhookResponseDTO {
  @ApiProperty({ description: 'Indica que o evento foi recebido', example: true })
  received: boolean;

  @ApiProperty({ description: 'Indica que o evento já havia sido processado', example: false })
  duplicate: boolean;
}
