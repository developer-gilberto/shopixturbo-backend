import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { CacheService } from 'src/common/services/cache/cache.service';
import { ShopeeAuthService } from '../integrations/shopee/auth/shopee-auth.service';
import { ShopeeTokenService } from '../integrations/shopee/token/shopee-token.service';
import { OrderStatus, TimeRangeField } from './orders.enum';
import { OrdersService } from './orders.service';
import { GetOrderDetails, GetOrderList } from './orders.type';

describe('OrdersService', () => {
  let service: OrdersService;
  let shopeeTokenService: jest.Mocked<ShopeeTokenService>;
  let shopeeAuthService: jest.Mocked<ShopeeAuthService>;
  let cacheService: { getOrSet: jest.Mock; getManyOrSet: jest.Mock };

  // Cache em memória para validar o comportamento de hit/miss sem Redis real.
  const cacheStore = new Map<string, unknown>();

  const mockTokenData = {
    access_token: 'access-token-123',
    external_shop_id: '1001',
  };

  beforeEach(async () => {
    cacheStore.clear();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: jest.fn((key: string) => {
              const values: Record<string, string> = {
                GET_ORDER_LIST_PATH: '/api/v2/order/get_order_list',
                GET_ORDER_DETAIL_PATH: '/api/v2/order/get_order_detail',
              };
              return values[key];
            }),
          },
        },
        {
          provide: ShopeeTokenService,
          useValue: { getValidAccessToken: jest.fn() },
        },
        {
          provide: ShopeeAuthService,
          useValue: { generateSignedUrl: jest.fn() },
        },
        {
          provide: CacheService,
          useValue: {
            getOrSet: jest.fn(async (key: string, _ttl: number, loader: () => Promise<unknown>) => {
              if (cacheStore.has(key)) return cacheStore.get(key);

              const value = await loader();
              cacheStore.set(key, value);
              return value;
            }),
            getManyOrSet: jest.fn(
              async (
                keys: string[],
                _ttl: number,
                loader: (missingKeys: string[]) => Promise<Map<string, unknown>>,
              ) => {
                const cached = new Map<string, unknown>();
                const missingKeys = keys.filter((key) => {
                  if (!cacheStore.has(key)) return true;

                  cached.set(key, cacheStore.get(key));
                  return false;
                });

                if (missingKeys.length === 0) return cached;

                const loaded = await loader(missingKeys);
                for (const [key, value] of loaded) {
                  cacheStore.set(key, value);
                  cached.set(key, value);
                }

                return cached;
              },
            ),
          },
        },
      ],
    }).compile();

    service = module.get(OrdersService);
    shopeeTokenService = module.get(ShopeeTokenService);
    shopeeAuthService = module.get(ShopeeAuthService);
    cacheService = module.get(CacheService);

    shopeeTokenService.getValidAccessToken.mockResolvedValue(mockTokenData as never);
    shopeeAuthService.generateSignedUrl.mockReturnValue('https://api.shopee.com/test?sign=abc');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('deve estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('getOrderList', () => {
    const orderListData: GetOrderList = {
      userId: 'user-1',
      shopId: 'shop-1',
      offset: 0,
      page_size: 20,
      interval_days: 15,
      time_range_field: TimeRangeField.CREATE_TIME,
      order_status: OrderStatus.COMPLETED,
    };

    it('deve retornar a lista de pedidos com sucesso', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ response: { order_list: [{ order_sn: '123' }] } }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      const result = await service.getOrderList(orderListData);

      expect(result).toEqual({ order_list: [{ order_sn: '123' }], more: false, next_cursor: null });
      expect(shopeeTokenService.getValidAccessToken).toHaveBeenCalledWith('user-1', 'shop-1');
      expect(shopeeAuthService.generateSignedUrl).toHaveBeenCalledWith({
        path: '/api/v2/order/get_order_list',
        accessToken: 'access-token-123',
        shopId: 1001,
      });
    });

    it('deve lançar HttpException quando a resposta da API não é ok', async () => {
      const mockResponse = {
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await expect(service.getOrderList(orderListData)).rejects.toThrow(HttpException);
    });

    it('deve incluir cursor e page_size na URL', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await service.getOrderList({ ...orderListData, page_size: 50 });

      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toContain('cursor=');
      expect(fetchCall).toContain('page_size=50');
    });

    it('deve enviar o cursor para a API da Shopee quando fornecido', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await service.getOrderList({ ...orderListData, cursor: '9' });

      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toContain('cursor=9');
    });

    it('deve incluir order_status na URL', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await service.getOrderList(orderListData);

      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toContain(`order_status=${OrderStatus.COMPLETED}`);
    });

    describe('modo "Meus pedidos" (my_orders)', () => {
      it('deve enviar somente os parâmetros obrigatórios da Shopee na primeira página', async () => {
        const mockResponse = {
          ok: true,
          json: jest.fn().mockResolvedValue({ response: {} }),
        };
        jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

        await service.getOrderList({
          userId: 'user-1',
          shopId: 'shop-1',
          offset: 0,
          page_size: 20,
          interval_days: 15,
          time_range_field: TimeRangeField.CREATE_TIME,
          my_orders: true,
        });

        const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
        const query = fetchCall.split('?')[1];
        const shopeeParams = query.split('&').map((entry) => entry.split('=')[0]);

        // signedUrl já contém os parâmetros comuns de autenticação (`sign` no mock);
        // além deles, só os quatro obrigatórios documentados pela Shopee.
        expect(shopeeParams).toEqual(['sign', 'page_size', 'time_range_field', 'time_from', 'time_to']);
        expect(query).toContain('page_size=20');
        expect(query).toContain('time_range_field=create_time');
        expect(query).toMatch(/time_from=\d+/);
        expect(query).toMatch(/time_to=\d+/);
        expect(query).not.toContain('cursor=');
        expect(query).not.toContain('order_status=');
        expect(query).not.toContain('response_optional_fields=');
        expect(query).not.toContain('request_order_status_pending=');
      });

      it('deve enviar cursor somente ao paginar, sem incluir order_status', async () => {
        const mockResponse = {
          ok: true,
          json: jest.fn().mockResolvedValue({ response: {} }),
        };
        jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

        await service.getOrderList({
          userId: 'user-1',
          shopId: 'shop-1',
          offset: 0,
          page_size: 20,
          interval_days: 15,
          time_range_field: TimeRangeField.CREATE_TIME,
          my_orders: true,
          cursor: '20',
        });

        const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
        expect(fetchCall).toContain('cursor=20');
        expect(fetchCall).not.toContain('order_status=');
        expect(fetchCall).not.toContain('response_optional_fields=');
        expect(fetchCall).not.toContain('request_order_status_pending=');
      });
    });

    it('deve consultar o dia inteiro em America/Sao_Paulo para "hoje"', async () => {
      // 31/01/2026 20:00 UTC = 31/01/2026 17:00 em São Paulo.
      const nowInSeconds = Date.UTC(2026, 0, 31, 20, 0) / 1000;
      jest.spyOn(Date, 'now').mockReturnValue(nowInSeconds * 1000);

      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      } as never);

      await service.getOrderList({
        ...orderListData,
        interval_days: 1,
        order_status: OrderStatus.READY_TO_SHIP,
      });

      const url = (fetchMock.mock.calls[0] as [string])[0];
      expect(url).toContain(`time_from=${Date.UTC(2026, 0, 31, 3, 0) / 1000}`);
      expect(url).toContain(`time_to=${Date.UTC(2026, 1, 1, 3, 0) / 1000}`);
      expect(url).toContain(`order_status=${OrderStatus.READY_TO_SHIP}`);
    });

    it('deve dividir 30 dias em duas janelas de até 15 dias', async () => {
      const nowInSeconds = Math.floor(new Date('2026-01-31T00:00:00.000Z').getTime() / 1000);
      const dayInSeconds = 60 * 60 * 24;
      jest.spyOn(Date, 'now').mockReturnValue(nowInSeconds * 1000);

      const fetchMock = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({
            response: { order_list: [{ order_sn: 'RECENTE' }], more: true, next_cursor: 'recente' },
          }),
        } as never)
        .mockResolvedValueOnce({
          ok: true,
          json: jest
            .fn()
            .mockResolvedValue({ response: { order_list: [{ order_sn: 'ANTIGO' }], more: false, next_cursor: '' } }),
        } as never);

      const result = await service.getOrderList({ ...orderListData, interval_days: 30 });

      expect(fetchMock).toHaveBeenCalledTimes(2);

      const [recentUrl, olderUrl] = (fetchMock.mock.calls as [string][]).map(([url]) => url);
      expect(recentUrl).toContain(`time_from=${nowInSeconds - 15 * dayInSeconds}`);
      expect(recentUrl).toContain(`time_to=${nowInSeconds}`);
      expect(olderUrl).toContain(`time_from=${nowInSeconds - 30 * dayInSeconds}`);
      expect(olderUrl).toContain(`time_to=${nowInSeconds - 15 * dayInSeconds}`);
      expect(recentUrl).toContain('page_size=10');
      expect(olderUrl).toContain('page_size=10');

      expect(result.order_list).toEqual([{ order_sn: 'RECENTE' }, { order_sn: 'ANTIGO' }]);
      expect(result.more).toBe(true);
      expect(result.next_cursor).toEqual(expect.any(String));
    });

    it('deve continuar a paginação apenas na janela que ainda possui cursor', async () => {
      const nowInSeconds = Math.floor(new Date('2026-01-31T00:00:00.000Z').getTime() / 1000);
      const dayInSeconds = 60 * 60 * 24;
      jest.spyOn(Date, 'now').mockReturnValue(nowInSeconds * 1000);

      const fetchMock = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({
            response: { order_list: [{ order_sn: 'RECENTE' }], more: true, next_cursor: 'recente' },
          }),
        } as never)
        .mockResolvedValueOnce({
          ok: true,
          json: jest
            .fn()
            .mockResolvedValue({ response: { order_list: [{ order_sn: 'ANTIGO' }], more: false, next_cursor: '' } }),
        } as never)
        .mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ response: { order_list: [{ order_sn: 'RECENTE-2' }], more: false } }),
        } as never);

      const firstPage = await service.getOrderList({ ...orderListData, interval_days: 30 });
      const secondPage = await service.getOrderList({
        ...orderListData,
        interval_days: 30,
        cursor: firstPage.next_cursor ?? undefined,
      });

      expect(fetchMock).toHaveBeenCalledTimes(3);

      const thirdUrl = (fetchMock.mock.calls[2] as [string])[0];
      expect(thirdUrl).toContain('cursor=recente');
      expect(thirdUrl).toContain(`time_from=${nowInSeconds - 15 * dayInSeconds}`);
      expect(thirdUrl).toContain(`time_to=${nowInSeconds}`);
      expect(thirdUrl).toContain('page_size=20');

      expect(secondPage.order_list).toEqual([{ order_sn: 'RECENTE-2' }]);
      expect(secondPage.more).toBe(false);
      expect(secondPage.next_cursor).toBeNull();
    });

    it('deve reutilizar o cache em chamadas idênticas', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-01-31T00:00:00.000Z').getTime());

      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({
          response: { order_list: [{ order_sn: '123' }], more: false, next_cursor: '' },
        }),
      } as never);

      const first = await service.getOrderList(orderListData);
      const second = await service.getOrderList(orderListData);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(second).toEqual(first);
    });

    it('deve usar TTL de 240s para "hoje" e 300s para os demais intervalos', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-01-31T00:00:00.000Z').getTime());
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      } as never);

      await service.getOrderList({ ...orderListData, interval_days: 1 });
      await service.getOrderList({ ...orderListData, interval_days: 15 });
      await service.getOrderList({ ...orderListData, interval_days: 30 });

      const ttls = cacheService.getOrSet.mock.calls.map(([, ttl]) => ttl);
      expect(ttls).toEqual([240, 300, 300, 300]);
    });

    it('deve cachear cada janela de 30 dias e evitar novas chamadas à Shopee', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-01-31T00:00:00.000Z').getTime());

      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({
          response: { order_list: [{ order_sn: '123' }], more: false, next_cursor: '' },
        }),
      } as never);

      await service.getOrderList({ ...orderListData, interval_days: 30 });
      await service.getOrderList({ ...orderListData, interval_days: 30 });

      expect(fetchMock).toHaveBeenCalledTimes(2);

      const keys = cacheService.getOrSet.mock.calls.map(([key]) => key as string);
      expect(keys).toHaveLength(4);
      expect(new Set(keys.slice(0, 2)).size).toBe(2);
      expect(keys.slice(0, 2)).toEqual(keys.slice(2, 4));
    });

    it('deve manter a chave estável dentro do bucket e trocá-la no bucket seguinte', async () => {
      const base = new Date('2026-01-31T00:00:00.000Z').getTime();
      const nowMock = jest.spyOn(Date, 'now').mockReturnValue(base);

      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      } as never);

      await service.getOrderList(orderListData);

      nowMock.mockReturnValue(base + 299_000);
      await service.getOrderList(orderListData);

      nowMock.mockReturnValue(base + 300_000);
      await service.getOrderList(orderListData);

      const keys = cacheService.getOrSet.mock.calls.map(([key]) => key as string);
      expect(keys[0]).toEqual(keys[1]);
      expect(keys[2]).not.toEqual(keys[0]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('getOrderDetails', () => {
    const orderDetailsData: GetOrderDetails = {
      userId: 'user-1',
      shopId: 'shop-1',
      order_id_list: ['ORDER-1', 'ORDER-2'],
    };

    it('deve retornar os detalhes dos pedidos com sucesso', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({
          response: { order_list: [{ order_sn: 'ORDER-1', status: 'COMPLETED' }] },
        }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      const result = await service.getOrderDetails(orderDetailsData);

      expect(result).toEqual({ order_list: [{ order_sn: 'ORDER-1', status: 'COMPLETED' }] });
      expect(shopeeTokenService.getValidAccessToken).toHaveBeenCalledWith('user-1', 'shop-1');
      expect(shopeeAuthService.generateSignedUrl).toHaveBeenCalledWith({
        path: '/api/v2/order/get_order_detail',
        accessToken: 'access-token-123',
        shopId: 1001,
      });
    });

    it('deve lançar HttpException quando a resposta da API não é ok', async () => {
      const mockResponse = {
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await expect(service.getOrderDetails(orderDetailsData)).rejects.toThrow(HttpException);
    });

    it('deve incluir order_sn_list na URL', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await service.getOrderDetails(orderDetailsData);

      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toContain('order_sn_list=ORDER-1,ORDER-2');
    });

    it('deve incluir request_order_status_pending=true na URL', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await service.getOrderDetails(orderDetailsData);

      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toContain('request_order_status_pending=true');
    });

    it('deve incluir response_optional_fields na URL', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      };
      jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse as never);

      await service.getOrderDetails(orderDetailsData);

      const fetchCall = (global.fetch as jest.Mock).mock.calls[0][0] as string;
      expect(fetchCall).toContain('response_optional_fields=');
    });

    it('deve reutilizar o cache de detalhes em chamadas idênticas', async () => {
      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest
          .fn()
          .mockResolvedValue({ response: { order_list: [{ order_sn: 'ORDER-1' }, { order_sn: 'ORDER-2' }] } }),
      } as never);

      const first = await service.getOrderDetails(orderDetailsData);
      const second = await service.getOrderDetails(orderDetailsData);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(second).toEqual(first);
    });

    it('deve buscar na Shopee apenas os pedidos ausentes no cache', async () => {
      const fetchMock = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ response: { order_list: [{ order_sn: 'ORDER-1' }] } }),
        } as never)
        .mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ response: { order_list: [{ order_sn: 'ORDER-2' }] } }),
        } as never);

      const first = await service.getOrderDetails({ ...orderDetailsData, order_id_list: ['ORDER-1'] });
      const second = await service.getOrderDetails({
        ...orderDetailsData,
        order_id_list: ['ORDER-1', 'ORDER-2'],
      });

      expect(fetchMock).toHaveBeenCalledTimes(2);

      const secondUrl = (fetchMock.mock.calls[1] as [string])[0];
      expect(secondUrl).toContain('order_sn_list=ORDER-2');
      expect(secondUrl).not.toContain('order_sn_list=ORDER-1');

      expect(first.order_list).toEqual([{ order_sn: 'ORDER-1' }]);
      expect(second.order_list).toEqual([{ order_sn: 'ORDER-1' }, { order_sn: 'ORDER-2' }]);
    });

    it('deve usar TTL de 10 minutos para os detalhes', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ response: {} }),
      } as never);

      await service.getOrderDetails(orderDetailsData);

      expect(cacheService.getManyOrSet.mock.calls[0][1]).toBe(600);
    });

    it('não reutiliza detalhes de outra loja', async () => {
      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ response: { order_list: [{ order_sn: 'ORDER-1' }] } }),
      } as never);

      await service.getOrderDetails({ ...orderDetailsData, order_id_list: ['ORDER-1'] });
      await service.getOrderDetails({ ...orderDetailsData, shopId: 'shop-2', order_id_list: ['ORDER-1'] });

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
