import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { CacheService } from 'src/common/services/cache/cache.service';
import { cache } from 'src/configs/cache.config';
import { constants } from 'src/configs/constants.config';
import { MarketplaceType, Product } from 'src/generated/prisma/client';
import { ShopeeAuthService } from '../integrations/shopee/auth/shopee-auth.service';
import { ShopeeTokenService } from '../integrations/shopee/token/shopee-token.service';
import { OrderStatus, TimeRangeField } from '../orders/orders.enum';
import { OrdersService } from '../orders/orders.service';
import { ProductsService } from '../products/products.service';
import { OrdersReportService } from './orders-report.service';
import type { OrderEscrowDetail } from './orders-report.type';
import { OrdersReportCalculator } from './orders-report-calculator.service';

describe('OrdersReportService', () => {
  let service: OrdersReportService;
  let ordersService: jest.Mocked<OrdersService>;
  let productsService: jest.Mocked<ProductsService>;
  let cacheService: { getOrSet: jest.Mock; getManyOrSet: jest.Mock; invalidateByPrefix: jest.Mock };

  // Cache em memória para validar hit/miss e carregamento apenas dos ausentes.
  const cacheStore = new Map<string, unknown>();

  const getOrderListData = {
    userId: 'user-1',
    shopId: 'shop-1',
    offset: 0,
    page_size: 20,
    interval_days: 7,
    time_range_field: TimeRangeField.CREATE_TIME,
    order_status: OrderStatus.COMPLETED,
  };

  const ordersList = {
    more: true,
    next_cursor: '3',
    order_list: [
      {
        order_sn: '260830NDGSTMP6',
        order_status: OrderStatus.COMPLETED,
        country: 'BR',
        total_amount: 68.51,
        order_creation_time: 1750000000,
      },
    ],
  };

  const escrowDetail: OrderEscrowDetail = {
    order_sn: '260830NDGSTMP6',
    buyer_user_name: 'local_regress.br',
    buyer_payment_info: {
      buyer_payment_method: 'Pix',
      buyer_total_amount: 68.51,
      merchant_subtotal: 58.89,
      shipping_fee: 9.62,
    },
    order_income: {
      actual_shipping_fee: 9.62,
      buyer_paid_shipping_fee: 9.62,
      shopee_shipping_rebate: 0,
      shipping_fee_discount_from_3pl: 0,
      commission_fee: 0,
      service_fee: 0,
      buyer_total_amount: 68.51,
      cost_of_goods_sold: 58.89,
      escrow_amount: 55.46,
      order_selling_price: 58.89,
      items: [
        {
          item_id: 885178163,
          item_name: 'Mouse',
          item_sku: 'mouse-sku',
          model_sku: '',
          quantity_purchased: 1,
          discounted_price: 34.9,
          selling_price: 34.9,
          original_price: 34.9,
        },
        {
          item_id: 885178164,
          item_name: 'Lanterna',
          item_sku: 'lanterna-sku',
          model_sku: '',
          quantity_purchased: 1,
          discounted_price: 23.99,
          selling_price: 23.99,
          original_price: 23.99,
        },
      ],
    },
    return_order_sn_list: [],
  };

  const products: Product[] = [
    {
      id: 'prod-885178163',
      marketplace: MarketplaceType.SHOPEE,
      category_id: 0,
      name: 'Mouse',
      sku: 'mouse-sku',
      image_url: null,
      stock: 0,
      sale_price_cents: 3490,
      cost_price_cents: 1500,
      government_taxes: 200,
      external_id: '885178163',
      external_created_at: null,
      external_updated_at: new Date(),
      deleted_at: null,
      item_status: 'NORMAL',
      created_at: new Date(),
      updated_at: new Date(),
      shop_id: 'shop-1',
    },
    {
      id: 'prod-885178164',
      marketplace: MarketplaceType.SHOPEE,
      category_id: 0,
      name: 'Lanterna',
      sku: 'lanterna-sku',
      image_url: null,
      stock: 0,
      sale_price_cents: 2399,
      cost_price_cents: 1000,
      government_taxes: 150,
      external_id: '885178164',
      external_created_at: null,
      external_updated_at: new Date(),
      deleted_at: null,
      item_status: 'NORMAL',
      created_at: new Date(),
      updated_at: new Date(),
      shop_id: 'shop-1',
    },
  ];

  const mockFetchOk = (payload: unknown) =>
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => payload,
    } as Response);

  const mockFetchFail = (status: number, statusText: string) =>
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status,
      statusText,
    } as Response);

  beforeEach(async () => {
    cacheStore.clear();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersReportService,
        OrdersReportCalculator,
        {
          provide: ConfigService,
          useValue: { getOrThrow: jest.fn().mockReturnValue('/api/escrow-detail-batch') },
        },
        {
          provide: ShopeeTokenService,
          useValue: {
            getValidAccessToken: jest.fn().mockResolvedValue({
              access_token: 'token',
              external_shop_id: '1',
            }),
          },
        },
        {
          provide: ShopeeAuthService,
          useValue: { generateSignedUrl: jest.fn().mockReturnValue('https://partner.shopeemobile.com/path') },
        },
        {
          provide: OrdersService,
          useValue: { getOrderList: jest.fn(), getOrderDetails: jest.fn() },
        },
        {
          provide: ProductsService,
          useValue: { getEspecificProductsByIds: jest.fn() },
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

    service = module.get(OrdersReportService);
    ordersService = module.get(OrdersService);
    productsService = module.get(ProductsService);
    cacheService = module.get(CacheService);

    ordersService.getOrderDetails.mockResolvedValue({ order_list: [] } as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('getOrdersTotals', () => {
    const mockFetchEchoEscrow = () =>
      jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
        const orderSns = JSON.parse((init as RequestInit).body as string).order_sn_list as string[];

        return {
          ok: true,
          json: async () => ({
            response: orderSns.map((order_sn) => ({ escrow_detail: { ...escrowDetail, order_sn } })),
          }),
        } as Response;
      });

    it('soma todas as páginas da listagem e calcula totais e rankings do período', async () => {
      ordersService.getOrderList
        .mockResolvedValueOnce({ order_list: [{ order_sn: 'A' }], more: true, next_cursor: 'c1' } as never)
        .mockResolvedValueOnce({ order_list: [{ order_sn: 'B' }], more: false, next_cursor: null } as never);
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
      mockFetchEchoEscrow();

      const result = await service.getOrdersTotals(getOrderListData);

      expect(ordersService.getOrderList).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ cursor: 'c1', offset: 0, page_size: constants.ORDER_LIST_MAX_PAGE_SIZE }),
      );
      expect(result.summary.total_orders).toBe(2);
      expect(result.summary.total_revenue).toBeCloseTo(117.78, 2);
      expect(result.summary.total_net_profit).toBeCloseTo(60.78, 2);

      expect(result.product_rankings.topSelling.map((item) => item.item_id)).toEqual([885178163, 885178164]);
      expect(result.product_rankings.topSelling[0].quantity).toBe(2);
      expect(result.product_rankings.topProfitable[0]).toEqual(
        expect.objectContaining({ item_id: 885178163, name: 'Mouse', sku: 'mouse-sku' }),
      );
      expect(result.product_rankings.topProfitable[0].net_profit).toBeCloseTo(35.8, 2);
    });

    it('envia ao escrow no máximo 50 pedidos por chamada, em lotes', async () => {
      ordersService.getOrderList.mockResolvedValueOnce({
        order_list: Array.from({ length: 60 }, (_, index) => ({ order_sn: `SN-${index}` })),
        more: false,
        next_cursor: null,
      } as never);
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
      const fetchSpy = mockFetchEchoEscrow();

      await service.getOrdersTotals(getOrderListData);

      const batchSizes = fetchSpy.mock.calls.map(
        ([, init]) => JSON.parse((init as RequestInit).body as string).order_sn_list.length,
      );
      expect(batchSizes).toEqual([50, 10]);
    });

    it('lança BadRequestException quando o período excede o limite de páginas', async () => {
      ordersService.getOrderList.mockResolvedValue({
        order_list: [{ order_sn: 'A' }],
        more: true,
        next_cursor: 'next',
      } as never);

      await expect(service.getOrdersTotals(getOrderListData)).rejects.toThrow(BadRequestException);
      expect(ordersService.getOrderList).toHaveBeenCalledTimes(constants.MAX_ORDER_LIST_PAGES_FOR_TOTALS);
    });

    it('reutiliza o cache dos totais em chamadas repetidas', async () => {
      ordersService.getOrderList.mockResolvedValue({
        order_list: [{ order_sn: escrowDetail.order_sn }],
        more: false,
        next_cursor: null,
      } as never);
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
      mockFetchEchoEscrow();

      const first = await service.getOrdersTotals(getOrderListData);
      const second = await service.getOrdersTotals(getOrderListData);

      expect(second).toEqual(first);
      expect(ordersService.getOrderList).toHaveBeenCalledTimes(1);
    });
  });

  describe('getOrdersReport', () => {
    it('monta o relatório completo com custos e lucros calculados', async () => {
      ordersService.getOrderList.mockResolvedValue(ordersList as never);
      ordersService.getOrderDetails.mockResolvedValue({
        order_list: [
          {
            order_sn: '260830NDGSTMP6',
            create_time: 1750000000,
            shipping_carrier: 'Shopee Xpress',
            package_list: [{ shipping_carrier: 'Shopee Xpress', logistics_channel_id: 30029 }],
          },
        ],
      } as never);
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
      const fetchSpy = mockFetchOk({ response: [{ escrow_detail: escrowDetail }] });

      const result = await service.getOrdersReport(getOrderListData);

      expect(ordersService.getOrderList).toHaveBeenCalledWith(getOrderListData);
      expect(ordersService.getOrderDetails).toHaveBeenCalledWith({
        userId: 'user-1',
        shopId: 'shop-1',
        order_id_list: ['260830NDGSTMP6'],
      });
      expect(productsService.getEspecificProductsByIds).toHaveBeenCalledWith('user-1', 'shop-1', [
        '885178163',
        '885178164',
      ]);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/path'),
        expect.objectContaining({ method: 'POST' }),
      );

      expect(result.orders).toHaveLength(1);
      const order = result.orders[0];
      expect(order.order_sn).toBe('260830NDGSTMP6');
      expect(order.create_time).toBe(1750000000);
      expect(order.shipping_carrier).toBe('Shopee Xpress');
      expect(order.logistics_channel_id).toBe(30029);
      expect(order.order_status).toBe(OrderStatus.COMPLETED);
      expect(order.payment_method).toBe('Pix');
      expect(order.total_amount).toBeCloseTo(58.89, 2);
      expect(order.total_government_taxes).toBeCloseTo(3.5, 2);
      expect(order.items_cost).toBeCloseTo(25, 2);
      expect(order.shipping_paid_by_seller).toBeCloseTo(0, 2);
      expect(order.shopee_commission).toBeCloseTo(0, 2);
      expect(order.total_cost).toBeCloseTo(28.5, 2);
      expect(order.net_profit_margin).toBeCloseTo(30.39, 2);
      expect(order.items_breakdown).toHaveLength(2);
      expect(order.items_breakdown[0].is_matched_to_product).toBe(true);

      expect(result.summary.total_orders).toBe(1);
      expect(result.summary.total_revenue).toBeCloseTo(58.89, 2);
      expect(result.summary.total_shopee_commission).toBeCloseTo(0, 2);
      expect(result.summary.total_items_cost).toBeCloseTo(25, 2);
      expect(result.summary.total_cost).toBeCloseTo(28.5, 2);
      expect(result.summary.total_net_profit).toBeCloseTo(30.39, 2);
      expect(result.summary.unmatched_item_skus).toEqual([]);
      expect(result.summary.products_with_missing_cost_data).toEqual([]);
      expect(result.summary.orders_with_missing_cost_data).toEqual([]);

      expect(result.pagination).toEqual({ more: true, next_cursor: '3' });
    });

    it('mantém o relatório mesmo quando a data de criação não pode ser carregada', async () => {
      ordersService.getOrderList.mockResolvedValue(ordersList as never);
      ordersService.getOrderDetails.mockRejectedValue(new Error('Shopee indisponível'));
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
      mockFetchOk({ response: [{ escrow_detail: escrowDetail }] });

      const result = await service.getOrdersReport(getOrderListData);

      expect(result.orders[0].create_time).toBeNull();
    });

    it('lança NotFoundException quando não há pedidos na lista', async () => {
      ordersService.getOrderList.mockResolvedValue({ order_list: [] } as never);

      await expect(service.getOrdersReport(getOrderListData)).rejects.toThrow(
        new NotFoundException('Nenhum pedido encontrado'),
      );
    });

    it('lança NotFoundException quando não há detalhes financeiros', async () => {
      ordersService.getOrderList.mockResolvedValue(ordersList as never);
      mockFetchOk({ response: [] });

      await expect(service.getOrdersReport(getOrderListData)).rejects.toThrow(
        new NotFoundException('Detalhes do pagamento dos pedidos não encontrados'),
      );
    });

    it('lança NotFoundException quando um pedido não possui detalhes correspondentes', async () => {
      ordersService.getOrderList.mockResolvedValue({
        order_list: [
          { order_sn: 'PEDIDO-SEM-DETAIL', order_status: OrderStatus.COMPLETED },
          { order_sn: escrowDetail.order_sn, order_status: OrderStatus.COMPLETED },
        ],
      } as never);
      mockFetchOk({
        response: [{ escrow_detail: escrowDetail }],
      });
      productsService.getEspecificProductsByIds.mockResolvedValue([] as never);

      await expect(service.getOrdersReport(getOrderListData)).rejects.toThrow(
        new NotFoundException('Detalhes de pagamento não encontrados para o pedido PEDIDO-SEM-DETAIL'),
      );
    });

    describe('filtro "Pagamento aprovado" (my_orders)', () => {
      const myOrdersData = {
        ...getOrderListData,
        order_status: undefined,
        my_orders: true,
      };

      it('lista apenas pedidos pagos, excluindo não pagos, cancelados e devolvidos/reembolsados', async () => {
        ordersService.getOrderList.mockResolvedValue({
          more: true,
          next_cursor: '3',
          order_list: [
            { order_sn: 'UNPAID-1', order_status: OrderStatus.UNPAID },
            { order_sn: 'CANCELLED-1', order_status: OrderStatus.CANCELLED },
            { order_sn: 'RETURNED-1', order_status: OrderStatus.COMPLETED },
            { order_sn: escrowDetail.order_sn, order_status: OrderStatus.COMPLETED },
          ],
        } as never);
        ordersService.getOrderDetails.mockResolvedValue({
          order_list: [
            { order_sn: 'CANCELLED-1', order_status: OrderStatus.CANCELLED },
            { order_sn: 'RETURNED-1', order_status: OrderStatus.COMPLETED, cancel_by: 'buyer' },
            { order_sn: escrowDetail.order_sn, order_status: OrderStatus.COMPLETED },
          ],
        } as never);
        productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
        mockFetchOk({
          response: [
            { escrow_detail: { ...escrowDetail, order_sn: 'CANCELLED-1' } },
            {
              escrow_detail: {
                ...escrowDetail,
                order_sn: 'RETURNED-1',
                return_order_sn_list: ['RETURN-1'],
              },
            },
            { escrow_detail: escrowDetail },
          ],
        });

        const result = await service.getOrdersReport(myOrdersData);

        expect(result.orders.map((order) => order.order_sn)).toEqual([escrowDetail.order_sn]);
        expect(result.summary.total_orders).toBe(1);
        expect(result.pagination).toEqual({ more: true, next_cursor: '3' });
      });

      it('mantém a paginação quando a página só contém pedidos não pagos ou cancelados', async () => {
        ordersService.getOrderList.mockResolvedValue({
          more: true,
          next_cursor: '20',
          order_list: [{ order_sn: 'UNPAID-1', order_status: OrderStatus.UNPAID }],
        } as never);
        productsService.getEspecificProductsByIds.mockResolvedValue([] as never);
        mockFetchOk({ response: [] });

        const result = await service.getOrdersReport(myOrdersData);

        expect(result.orders).toEqual([]);
        expect(result.summary.total_orders).toBe(0);
        expect(result.pagination).toEqual({ more: true, next_cursor: '20' });
      });

      it('conta nos totais apenas pedidos pagos não cancelados nem devolvidos/reembolsados', async () => {
        ordersService.getOrderList.mockResolvedValueOnce({
          order_list: [
            { order_sn: 'UNPAID-1' },
            { order_sn: 'CANCELLED-1' },
            { order_sn: 'RETURNED-1' },
            { order_sn: escrowDetail.order_sn },
          ],
          more: false,
          next_cursor: null,
        } as never);
        ordersService.getOrderDetails.mockResolvedValue({
          order_list: [
            { order_sn: 'CANCELLED-1', order_status: OrderStatus.CANCELLED },
            { order_sn: 'RETURNED-1', order_status: OrderStatus.COMPLETED },
            { order_sn: escrowDetail.order_sn, order_status: OrderStatus.COMPLETED },
          ],
        } as never);
        productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
        jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
          const body = (init as RequestInit | undefined)?.body;

          if (body) {
            const orderSns = JSON.parse(body as string).order_sn_list as string[];
            return {
              ok: true,
              json: async () => ({
                response: orderSns
                  .filter((orderSn) => orderSn !== 'UNPAID-1')
                  .map((order_sn) => ({
                    escrow_detail: {
                      ...escrowDetail,
                      order_sn,
                      return_order_sn_list: order_sn === 'RETURNED-1' ? ['RETURN-1'] : [],
                    },
                  })),
              }),
            } as Response;
          }

          return { ok: true, json: async () => ({ response: {} }) } as Response;
        });

        const result = await service.getOrdersTotals(myOrdersData);

        expect(result.summary.total_orders).toBe(1);
      });
    });

    it('propaga HttpException quando a API de escrow retorna erro HTTP', async () => {
      ordersService.getOrderList.mockResolvedValue(ordersList as never);
      mockFetchFail(500, 'Internal Server Error');

      await expect(service.getOrdersReport(getOrderListData)).rejects.toThrow(expect.objectContaining({ status: 500 }));
    });

    it('cacheia o escrow por pedido e evita nova chamada ao repetir o relatório', async () => {
      ordersService.getOrderList.mockResolvedValue(ordersList as never);
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
      const fetchSpy = mockFetchOk({ response: [{ escrow_detail: escrowDetail }] });

      await service.getOrdersReport(getOrderListData);
      await service.getOrdersReport(getOrderListData);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(cacheService.getManyOrSet).toHaveBeenCalledTimes(1);
      expect(cacheService.getManyOrSet.mock.calls[0][0]).toEqual([
        cache.shopeeEscrowDetailKey(getOrderListData.userId, getOrderListData.shopId, escrowDetail.order_sn),
      ]);
      expect(cacheService.getManyOrSet.mock.calls[0][1]).toBe(24 * 60 * 60);
    });

    it('cacheia o relatório composto e não recalcula em chamadas repetidas', async () => {
      ordersService.getOrderList.mockResolvedValue(ordersList as never);
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);
      mockFetchOk({ response: [{ escrow_detail: escrowDetail }] });

      const first = await service.getOrdersReport(getOrderListData);
      const second = await service.getOrdersReport(getOrderListData);

      expect(second).toEqual(first);
      expect(ordersService.getOrderList).toHaveBeenCalledTimes(1);
      expect(productsService.getEspecificProductsByIds).toHaveBeenCalledTimes(1);
      expect(cacheService.getOrSet).toHaveBeenCalledWith(
        cache.ordersReportKey({
          userId: 'user-1',
          shopId: 'shop-1',
          intervalDays: 7,
          orderStatus: OrderStatus.COMPLETED,
          timeRangeField: TimeRangeField.CREATE_TIME,
          offset: 0,
          pageSize: 20,
        }),
        45,
        expect.any(Function),
      );
    });

    it('usa parâmetros diferentes (cursor/página) em chaves de relatório distintas', () => {
      const base = {
        userId: 'user-1',
        shopId: 'shop-1',
        intervalDays: 7,
        orderStatus: OrderStatus.COMPLETED,
        timeRangeField: TimeRangeField.CREATE_TIME,
        offset: 0,
        pageSize: 20,
      };

      expect(cache.ordersReportKey(base)).not.toEqual(cache.ordersReportKey({ ...base, cursor: 'abc' }));
      expect(cache.ordersReportKey(base)).not.toEqual(cache.ordersReportKey({ ...base, offset: 20 }));
      expect(cache.ordersReportKey(base).startsWith(cache.ordersReportPrefix('shop-1'))).toBe(true);
    });

    it('busca na Shopee apenas os pedidos ausentes no cache, preservando a ordem solicitada', async () => {
      const detailA = { ...escrowDetail, order_sn: 'A' };
      const detailB = { ...escrowDetail, order_sn: 'B' };
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ response: [{ escrow_detail: detailA }] }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ response: [{ escrow_detail: detailB }] }),
        } as Response);

      const first = await service.getEscrowDetailsBatch({
        userId: 'user-1',
        shopId: 'shop-1',
        order_ids: ['A'],
      });
      const second = await service.getEscrowDetailsBatch({
        userId: 'user-1',
        shopId: 'shop-1',
        order_ids: ['A', 'B'],
      });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(JSON.parse((fetchSpy.mock.calls[1][1] as RequestInit).body as string)).toEqual({ order_sn_list: ['B'] });
      expect(first.map((detail) => detail.order_sn)).toEqual(['A']);
      expect(second.map((detail) => detail.order_sn)).toEqual(['A', 'B']);
    });

    it('não reutiliza escrow de outra loja', async () => {
      const fetchSpy = mockFetchOk({ response: [{ escrow_detail: escrowDetail }] });

      await service.getEscrowDetailsBatch({
        userId: 'user-1',
        shopId: 'shop-1',
        order_ids: [escrowDetail.order_sn],
      });
      await service.getEscrowDetailsBatch({
        userId: 'user-1',
        shopId: 'shop-2',
        order_ids: [escrowDetail.order_sn],
      });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('usa uniqueProductIds sem duplicatas ao buscar produtos', async () => {
      ordersService.getOrderList.mockResolvedValue({
        order_list: [
          { order_sn: 'A', order_status: OrderStatus.COMPLETED },
          { order_sn: 'B', order_status: OrderStatus.COMPLETED },
        ],
      } as never);
      mockFetchOk({
        response: [
          { escrow_detail: { ...escrowDetail, order_sn: 'A' } },
          { escrow_detail: { ...escrowDetail, order_sn: 'B' } },
        ],
      });
      productsService.getEspecificProductsByIds.mockResolvedValue(products as never);

      await service.getOrdersReport(getOrderListData);

      expect(productsService.getEspecificProductsByIds).toHaveBeenCalledWith('user-1', 'shop-1', [
        '885178163',
        '885178164',
      ]);
    });
  });
});
