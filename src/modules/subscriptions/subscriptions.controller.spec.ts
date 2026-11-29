import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

describe('SubscriptionsController', () => {
  let controller: SubscriptionsController;
  let service: {
    getByUserId: jest.Mock;
    createCheckoutSession: jest.Mock;
    createPortalSession: jest.Mock;
    handleWebhook: jest.Mock;
  };

  beforeEach(async () => {
    service = {
      getByUserId: jest.fn().mockResolvedValue({ status: 'NONE' }),
      createCheckoutSession: jest.fn().mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' }),
      createPortalSession: jest.fn().mockResolvedValue({ url: 'https://billing.stripe.com/p/session_test_123' }),
      handleWebhook: jest.fn().mockResolvedValue({ received: true, duplicate: false }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SubscriptionsController],
      providers: [{ provide: SubscriptionsService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get(SubscriptionsController);
  });

  it('deve retornar o status da assinatura do usuário autenticado', async () => {
    const result = await controller.me({ id: 'user-1' } as never);

    expect(result).toEqual({ status: 'NONE' });
    expect(service.getByUserId).toHaveBeenCalledWith('user-1');
  });

  it('deve criar checkout usando o id do usuário do token', async () => {
    const result = await controller.createCheckoutSession({ id: 'user-1' } as never, {
      idempotency_key: 'd290f1ee-6c54-4b01-90e6-d701748f0851',
    });

    expect(result).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' });
    expect(service.createCheckoutSession).toHaveBeenCalledWith('user-1', 'd290f1ee-6c54-4b01-90e6-d701748f0851');
  });

  it('deve rejeitar webhook sem corpo bruto ou assinatura', async () => {
    await expect(controller.handleWebhook({ rawBody: undefined } as never, undefined)).rejects.toThrow(
      BadRequestException,
    );
    expect(service.handleWebhook).not.toHaveBeenCalled();
  });

  it('deve encaminhar webhook com corpo bruto e assinatura', async () => {
    const payload = Buffer.from('{}');

    const result = await controller.handleWebhook({ rawBody: payload } as never, 'valid-signature');

    expect(result).toEqual({ received: true, duplicate: false });
    expect(service.handleWebhook).toHaveBeenCalledWith(payload, 'valid-signature');
  });
});
