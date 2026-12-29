import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from 'src/common/services/cache/cache.service';
import { cache } from 'src/configs/cache.config';
import { Env } from 'src/configs/env.schema';
import { getTimeRanges, type TimeRange } from 'src/utils/getTimeRanger';
import { ShopeeAuthService } from '../integrations/shopee/auth/shopee-auth.service';
import { ShopeeTokenService } from '../integrations/shopee/token/shopee-token.service';
import { GetOrderDetails, GetOrderList } from './orders.type';

export interface ShopeeOrderListItem {
  order_sn: string;
  order_status: string;
  [key: string]: unknown;
}

interface ShopeeOrderListPage {
  order_list?: ShopeeOrderListItem[];
  more?: boolean;
  next_cursor?: string;
}

export interface ShopeeOrderListResult {
  order_list: ShopeeOrderListItem[];
  more: boolean;
  next_cursor: string | null;
}

export interface ShopeeOrderPackage {
  shipping_carrier?: string;
  logistics_channel_id?: number;
  [key: string]: unknown;
}

export interface ShopeeOrderDetail {
  order_sn: string;
  create_time?: number;
  shipping_carrier?: string;
  package_list?: ShopeeOrderPackage[];
  [key: string]: unknown;
}

export interface ShopeeOrderDetailsResult {
  order_list: ShopeeOrderDetail[];
  [key: string]: unknown;
}

type WindowCursor = string | null;

const COMPOSITE_CURSOR_VERSION = 1;

function encodeWindowCursors(cursors: WindowCursor[]): string {
  return Buffer.from(JSON.stringify({ v: COMPOSITE_CURSOR_VERSION, cursors })).toString('base64url');
}

function decodeWindowCursors(cursor: string | undefined, windowCount: number): WindowCursor[] | null {
  if (!cursor) return null;

  try {
    const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      v?: unknown;
      cursors?: unknown;
    };

    if (
      decoded.v === COMPOSITE_CURSOR_VERSION &&
      Array.isArray(decoded.cursors) &&
      decoded.cursors.length === windowCount &&
      decoded.cursors.every((entry) => entry === null || typeof entry === 'string')
    ) {
      return decoded.cursors as WindowCursor[];
    }
  } catch {
    // Cursor antigo (não composto) ou inválido: reinicia pela janela mais recente.
  }

  return null;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  private readonly getOrderListPath: string;
  private readonly getOrderDetailsPath: string;

  constructor(
    private readonly configService: ConfigService<Env>,
    private readonly shopeeTokenService: ShopeeTokenService,
    private readonly shopeeAuthService: ShopeeAuthService,
    private readonly cacheService: CacheService,
  ) {
    this.getOrderListPath = this.configService.getOrThrow<string>('GET_ORDER_LIST_PATH');
    this.getOrderDetailsPath = this.configService.getOrThrow<string>('GET_ORDER_DETAIL_PATH');
  }

  async getOrderList(data: GetOrderList): Promise<ShopeeOrderListResult> {
    const cachedTokenAndShopId = await this.shopeeTokenService.getValidAccessToken(data.userId, data.shopId);

    const signedUrl = this.shopeeAuthService.generateSignedUrl({
      path: this.getOrderListPath,
      accessToken: cachedTokenAndShopId.access_token,
      shopId: Number(cachedTokenAndShopId.external_shop_id),
    });

    const bucketSeconds = cache.shopeeOrderListBucketSeconds(data.interval_days);
    const bucket = Math.floor(Date.now() / 1000 / bucketSeconds) * bucketSeconds;
    const ttl = cache.shopeeOrderListTTL(data.interval_days);
    const windows = getTimeRanges(data.interval_days, bucket);

    // Intervalos de até 15 dias continuam usando uma única requisição à Shopee.
    if (windows.length === 1) {
      return this.fetchOrderListPageCached({
        signedUrl,
        data,
        window: windows[0],
        cursor: data.cursor,
        pageSize: data.page_size,
        bucket,
        ttl,
      });
    }

    const storedCursors = decodeWindowCursors(data.cursor, windows.length);
    const isFirstPage = storedCursors === null;
    const cursors: WindowCursor[] = storedCursors ?? windows.map(() => null);

    const activeWindows = windows
      .map((window, index) => ({ window, index }))
      .filter(({ index }) => isFirstPage || cursors[index] !== null);

    if (activeWindows.length === 0) {
      return { order_list: [], more: false, next_cursor: null };
    }

    // Divide o page_size entre as janelas ativas para respeitar o total pedido.
    const pageSizePerWindow = Math.max(1, Math.floor(data.page_size / activeWindows.length));

    const pages = await Promise.all(
      activeWindows.map(async ({ window, index }) => {
        const page = await this.fetchOrderListPageCached({
          signedUrl,
          data,
          window,
          cursor: isFirstPage ? undefined : (cursors[index] ?? undefined),
          pageSize: pageSizePerWindow,
          bucket,
          ttl,
        });

        return { index, page };
      }),
    );

    const orderList: ShopeeOrderListItem[] = [];
    const seenOrderSns = new Set<string>();

    for (const { index, page } of pages) {
      for (const order of page.order_list ?? []) {
        if (seenOrderSns.has(order.order_sn)) continue;

        seenOrderSns.add(order.order_sn);
        orderList.push(order);
      }

      // Só é possível continuar uma janela quando a Shopee devolve um cursor.
      cursors[index] = page.more && page.next_cursor ? page.next_cursor : null;
    }

    const more = cursors.some((cursor) => cursor !== null);

    return {
      order_list: orderList,
      more,
      next_cursor: more ? encodeWindowCursors(cursors) : null,
    };
  }

  private async fetchOrderListPageCached(params: {
    signedUrl: string;
    data: GetOrderList;
    window: TimeRange;
    cursor?: string;
    pageSize: number;
    bucket: number;
    ttl: number;
  }): Promise<ShopeeOrderListResult> {
    const { signedUrl, data, window, cursor, pageSize, bucket, ttl } = params;

    const cacheKey = cache.shopeeOrderListKey({
      userId: data.userId,
      shopId: data.shopId,
      intervalDays: data.interval_days,
      orderStatus: data.my_orders ? 'MY_ORDERS' : (data.order_status ?? ''),
      timeRangeField: data.time_range_field,
      bucket,
      timeFrom: window.timestampFrom,
      timeTo: window.timestampTo,
      pageSize,
      cursor,
    });

    return this.cacheService.getOrSet(cacheKey, ttl, () =>
      this.fetchOrderListPage({ signedUrl, data, window, cursor, pageSize }),
    );
  }

  private async fetchOrderListPage(data: {
    signedUrl: string;
    data: GetOrderList;
    window: TimeRange;
    cursor?: string;
    pageSize: number;
  }): Promise<ShopeeOrderListResult> {
    const { signedUrl, data: orderListData, window, cursor, pageSize } = data;

    // No modo "Meus pedidos" a Shopee recebe somente os parâmetros obrigatórios
    // (time_range_field, time_from, time_to e page_size) mais os parâmetros comuns
    // de autenticação já presentes na signedUrl. O cursor só entra a partir da
    // segunda página, quando necessário para a paginação.
    const baseUrl = `${signedUrl}&page_size=${pageSize}&time_range_field=${orderListData.time_range_field}&time_from=${window.timestampFrom}&time_to=${window.timestampTo}`;
    const url = orderListData.my_orders
      ? `${baseUrl}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
      : `${baseUrl}&order_status=${orderListData.order_status}&cursor=${cursor ? encodeURIComponent(cursor) : ''}`;

    const encodeUrl = encodeURI(url);

    const response = await fetch(encodeUrl);

    if (!response.ok) {
      this.logger.error('API Shopee: falha ao buscar lista de pedidos: \n', response);
      throw new HttpException(`API Shopee: ${response.statusText}`, response.status, {
        cause: new Error(response.statusText),
      });
    }

    const ordersList = (await response.json()) as { response?: ShopeeOrderListPage };
    const page = ordersList.response ?? {};

    return {
      order_list: page.order_list ?? [],
      more: Boolean(page.more),
      next_cursor: page.next_cursor ?? null,
    };
  }

  async getOrderDetails(data: GetOrderDetails): Promise<ShopeeOrderDetailsResult> {
    const uniqueOrderIds = [...new Set(data.order_id_list)];

    if (uniqueOrderIds.length === 0) return { order_list: [] };

    const keyByOrderId = new Map(
      uniqueOrderIds.map((orderId) => [orderId, cache.shopeeOrderDetailKey(data.userId, data.shopId, orderId)]),
    );
    const orderIdByKey = new Map([...keyByOrderId].map(([orderId, key]) => [key, orderId]));

    const detailsByKey = await this.cacheService.getManyOrSet<ShopeeOrderDetail>(
      [...keyByOrderId.values()],
      cache.shopeeOrderDetailTTL,
      async (missingKeys) => {
        const response = await this.fetchOrderDetails({
          userId: data.userId,
          shopId: data.shopId,
          order_id_list: missingKeys.map((key) => orderIdByKey.get(key)!),
        });

        return new Map(
          (response.order_list ?? []).map((detail) => [
            cache.shopeeOrderDetailKey(data.userId, data.shopId, detail.order_sn),
            detail,
          ]),
        );
      },
    );

    const orderList = uniqueOrderIds
      .map((orderId) => detailsByKey.get(keyByOrderId.get(orderId)!))
      .filter((detail): detail is ShopeeOrderDetail => detail !== undefined);

    return { order_list: orderList };
  }

  private async fetchOrderDetails(data: GetOrderDetails): Promise<ShopeeOrderDetailsResult> {
    const cachedTokenAndShopId = await this.shopeeTokenService.getValidAccessToken(data.userId, data.shopId);

    const signedUrl = this.shopeeAuthService.generateSignedUrl({
      path: this.getOrderDetailsPath,
      accessToken: cachedTokenAndShopId.access_token,
      shopId: Number(cachedTokenAndShopId.external_shop_id),
    });

    const optionalFields =
      'buyer_user_id,buyer_username,estimated_shipping_fee,recipient_address,actual_shipping_fee ,goods_to_declare,note,note_update_time,item_list,pay_time,dropshipper, dropshipper_phone,split_up,buyer_cancel_reason,cancel_by,cancel_reason,actual_shipping_fee_confirmed,buyer_cpf_id,fulfillment_flag,pickup_done_time,package_list,shipping_carrier,payment_method,total_amount,buyer_username,invoice_data,order_chargeable_weight_gram,return_request_due_date,edt,payment_info';

    const url = `${signedUrl}&order_sn_list=${data.order_id_list}&request_order_status_pending=true&response_optional_fields=${optionalFields}`;

    const encodeUrl = encodeURI(url);

    const response = await fetch(encodeUrl);

    if (!response.ok) {
      this.logger.error('API Shopee: falha ao buscar detalhes de pedidos: \n', response);
      throw new HttpException(`API Shopee: ${response.statusText}`, response.status, {
        cause: new Error(response.statusText),
      });
    }

    const ordersDetails = (await response.json()) as { response?: ShopeeOrderDetailsResult };

    return ordersDetails.response ?? { order_list: [] };
  }
}
