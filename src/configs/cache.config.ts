import { createHash } from 'node:crypto';
import { constants } from './constants.config';

// A listagem de pedidos é a rota mais pesada do sistema. Para "hoje" o cache é
// menor porque novos pedidos aparecem a qualquer momento; para janelas maiores
// um TTL um pouco maior reduz a pressão sobre a API da Shopee sem prejudicar a
// percepção de atualização do usuário.
const ORDER_LIST_TTL_TODAY_SECONDS = 240;
const ORDER_LIST_TTL_DEFAULT_SECONDS = 300;
const ORDER_DETAIL_TTL_SECONDS = 60 * 10;
// Relatório composto: curto o suficiente para refletir novos pedidos, mas
// evita recalcular custos/impostos em navegações e paginação próximas.
const ORDERS_REPORT_TTL_SECONDS = 45;

export const cache = {
  userMeTTL: 60 * 5, // 5 minutos em segundos
  userMeKey: (userId: string) => `user:me:${userId}`,

  shopeeAccessTokenTTL: constants.ONE_HOUR_IN_SECONDS * 3, // 3 horas em segundos
  shopeeAccessTokenKey: (userId: string, internalShopId: string) => `shopee:access_token:${userId}:${internalShopId}`,

  shopeeShopFullTTL: constants.ONE_HOUR_IN_SECONDS,
  shopeeShopFullKey: (userId: string, shopId: string) => `shopee:full_shop:${userId}:${shopId}`,

  shopeeShopInfoTTL: constants.ONE_HOUR_IN_SECONDS,
  shopeeShopInfoKey: (userId: string, shopId: string) => `shopee:shop_info:v1:${userId}:${shopId}`,

  shopeeShopProfileTTL: constants.ONE_HOUR_IN_SECONDS,
  shopeeShopProfileKey: (userId: string, shopId: string) => `shopee:shop_profile:v1:${userId}:${shopId}`,

  /**
   * TTL do cache da listagem de pedidos da Shopee.
   *
   * O bucket de tempo usado na chave é igual ao TTL, então o valor cacheado
   * permanece válido durante toda a janela em que a chave é reutilizada.
   */
  shopeeOrderListTTL: (intervalDays: number) =>
    intervalDays === 1 ? ORDER_LIST_TTL_TODAY_SECONDS : ORDER_LIST_TTL_DEFAULT_SECONDS,

  /** Tamanho do bucket de tempo (em segundos) usado para estabilizar a chave. */
  shopeeOrderListBucketSeconds: (intervalDays: number) =>
    intervalDays === 1 ? ORDER_LIST_TTL_TODAY_SECONDS : ORDER_LIST_TTL_DEFAULT_SECONDS,

  shopeeOrderListKey: (params: {
    userId: string;
    shopId: string;
    intervalDays: number;
    orderStatus: string;
    timeRangeField: string;
    bucket: number;
    timeFrom: number;
    timeTo: number;
    pageSize: number;
    cursor?: string;
  }) => {
    // Cursors da Shopee podem ser longos e conter caracteres especiais. O hash
    // mantém a chave previsível e dentro de um tamanho razoável.
    const cursorKey = params.cursor ? createHash('sha256').update(params.cursor).digest('hex').slice(0, 24) : 'first';

    return [
      'shopee:orders:list',
      'v1',
      params.userId,
      params.shopId,
      params.intervalDays,
      params.orderStatus,
      params.timeRangeField,
      params.bucket,
      params.timeFrom,
      params.timeTo,
      params.pageSize,
      cursorKey,
    ].join(':');
  },

  /**
   * TTL dos detalhes do pedido. Como os detalhes mudam com o andamento do
   * pedido (status, rastreio, pacotes), o cache é curto para manter a tela
   * atualizada sem repetir chamadas em navegações próximas.
   */
  shopeeOrderDetailTTL: ORDER_DETAIL_TTL_SECONDS,

  shopeeOrderDetailKey: (userId: string, shopId: string, orderSn: string) =>
    `shopee:order_detail:v1:${userId}:${shopId}:${orderSn}`,

  /**
   * TTL do escrow por pedido. Os valores financeiros de um pedido são
   * basicamente imutáveis depois da conclusão, então 24h reduz drasticamente o
   * consumo de quota sem deixar os relatórios excessivamente defasados em caso
   * de devolução/estorno.
   */
  shopeeEscrowDetailTTL: constants.ONE_HOUR_IN_SECONDS * 24,

  shopeeEscrowDetailKey: (userId: string, shopId: string, orderSn: string) =>
    `shopee:escrow_detail:v1:${userId}:${shopId}:${orderSn}`,

  /**
   * Cache do relatório composto (listagem + escrow + custos/impostos).
   *
   * A chave começa pela loja para permitir invalidar tudo da loja quando os
   * custos ou impostos de produtos forem atualizados, e inclui todos os
   * parâmetros que alteram a resposta (filtros, paginação e cursor).
   */
  ordersReportTTL: ORDERS_REPORT_TTL_SECONDS,

  ordersReportPrefix: (shopId: string) => `orders:report:v1:${shopId}:`,

  ordersReportKey: (params: {
    userId: string;
    shopId: string;
    intervalDays: number;
    orderStatus: string;
    timeRangeField: string;
    offset: number;
    pageSize: number;
    cursor?: string;
    optionalFields?: string;
    logisticsChannelId?: number;
  }) => {
    const cursorKey = params.cursor ? createHash('sha256').update(params.cursor).digest('hex').slice(0, 24) : 'first';
    const fieldsKey = params.optionalFields
      ? createHash('sha256').update(params.optionalFields).digest('hex').slice(0, 16)
      : 'default';

    return [
      'orders:report',
      'v1',
      params.shopId,
      params.userId,
      params.intervalDays,
      params.orderStatus,
      params.timeRangeField,
      params.offset,
      params.pageSize,
      params.logisticsChannelId ?? 'all',
      fieldsKey,
      cursorKey,
    ].join(':');
  },

  /** Totais do período inteiro (sem paginação). Usa o mesmo prefixo de invalidação do relatório. */
  ordersTotalsKey: (params: {
    userId: string;
    shopId: string;
    intervalDays: number;
    orderStatus: string;
    timeRangeField: string;
  }) =>
    [
      'orders:report',
      'v1',
      params.shopId,
      params.userId,
      'totals',
      params.intervalDays,
      params.orderStatus,
      params.timeRangeField,
    ].join(':'),

  rateLimitKey: (resource: string, shopId: string) => `rate_limit:${resource}:${shopId}`,
  shopeeRateLimit: 5,
  shopeeRateLimitWindowMs: 2000,
};

export type Cache = typeof cache;
