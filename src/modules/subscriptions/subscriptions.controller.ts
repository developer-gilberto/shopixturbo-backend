import type { RawBodyRequest } from '@nestjs/common';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import type { TokenPayload } from 'src/common/types/token-payload.type';
import {
  CheckoutSessionResponseDTO,
  CreateCheckoutSessionDTO,
  PortalSessionResponseDTO,
  SubscriptionResponseDTO,
  WebhookResponseDTO,
} from './subscriptions.dto';
import { SubscriptionsService } from './subscriptions.service';

@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiResponse({
    status: HttpStatus.OK,
    type: SubscriptionResponseDTO,
    description: 'Retorna o status da assinatura do usuário autenticado',
  })
  async me(@CurrentUser() user: TokenPayload) {
    return await this.subscriptionsService.getByUserId(user.id);
  }

  @Post('checkout-session')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: CheckoutSessionResponseDTO,
    description: 'Cria uma sessão de pagamento mensal no Stripe',
  })
  async createCheckoutSession(@CurrentUser() user: TokenPayload, @Body() data: CreateCheckoutSessionDTO) {
    return await this.subscriptionsService.createCheckoutSession(user.id, data.idempotency_key);
  }

  @Post('portal-session')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: PortalSessionResponseDTO,
    description: 'Cria uma sessão do Customer Portal do Stripe',
  })
  async createPortalSession(@CurrentUser() user: TokenPayload) {
    return await this.subscriptionsService.createPortalSession(user.id);
  }

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: 'Stripe-Signature', description: 'Assinatura do evento enviada pelo Stripe', required: true })
  @ApiResponse({
    status: HttpStatus.OK,
    type: WebhookResponseDTO,
    description: 'Registra e processa um evento do Stripe',
  })
  async handleWebhook(@Req() request: RawBodyRequest<Request>, @Headers('stripe-signature') signature?: string) {
    if (!request.rawBody || !signature) {
      throw new BadRequestException('Corpo bruto ou assinatura do webhook ausente.');
    }

    return await this.subscriptionsService.handleWebhook(request.rawBody, signature);
  }
}
