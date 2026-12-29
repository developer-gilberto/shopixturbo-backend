import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from 'src/common/services/cache/cache.service';
import { cache } from 'src/configs/cache.config';
import { constants } from 'src/configs/constants.config';
import { Env } from 'src/configs/env.schema';
import { ShopeeAuthService } from '../integrations/shopee/auth/shopee-auth.service';
import { ShopeeTokenService } from '../integrations/shopee/token/shopee-token.service';
import type { ShopeeOrderDetail } from '../orders/orders.service';
import { OrdersService } from '../orders/orders.service';
import { GetOrderList } from '../orders/orders.type';
import { ProductsService } from '../products/products.service';
import {
  OrderReportItemDTO,
  OrdersReportResponseDTO,
  OrdersReportSummaryDTO,
  OrdersTotalsResponseDTO,
  ProductRankItemDTO,
} from './orders-report.dto';
import {
  EscrowDetailBatchResponse,
  GetOrderEscrowDetails,
  OrderEscrowDetail,
  ProductRankResult,
  SummaryResult,
} from './orders-report.type';
import { OrdersReportCalculator } from './orders-report-calculator.service';

interface OrderDetailsInfo {
  createTime: number | null;
  shippingCarrier: string | null;
  logisticsChannelId: number | null;
  orderStatus: string | null;
  cancelBy: string | null;
  cancelReason: string | null;
}

const CANCELLED_OR_RETURNED_STATUSES = new Set(['CANCELLED', 'IN_CANCEL', 'TO_RETURN', 'RETURNED']);

@Injectable()
export class OrdersReportService {
  private readonly logger = new Logger(OrdersService.name);

  private readonly getEscrowDetailsBatchPath: string;

  constructor(
    private readonly configService: ConfigService<Env>,
    private readonly shopeeTokenService: ShopeeTokenService,
    private readonly shopeeAuthService: ShopeeAuthService,
    private readonly ordersService: OrdersService,
    private readonly productsService: ProductsService,
    private readonly calculator: OrdersReportCalculator,
    private readonly cacheService: CacheService,
  ) {
    this.getEscrowDetailsBatchPath = this.configService.getOrThrow<string>('GET_ESCROW_DETAIL_BATCH_PATH');
  }

  async getOrdersReport(data: GetOrderList): Promise<OrdersReportResponseDTO> {
    const cacheKey = cache.ordersReportKey({
      userId: data.userId,
      shopId: data.shopId,
      intervalDays: data.interval_days,
      orderStatus: data.my_orders ? 'MY_ORDERS' : (data.order_status ?? ''),
      timeRangeField: data.time_range_field,
      offset: data.offset,
      pageSize: data.page_size,
      cursor: data.cursor,
      optionalFields: data.response_optional_fields,
      logisticsChannelId: data.logistics_channel_id,
    });

    return this.cacheService.getOrSet(cacheKey, cache.ordersReportTTL, () => this.buildOrdersReport(data));
  }

  /**
   * No filtro "Pagamento aprovado" (my_orders), entram apenas pedidos pagos
   * que não foram cancelados nem devolvidos/reembolsados.
   */
  private isCancelledOrReturnedOrder(details: OrderDetailsInfo | undefined, escrow: OrderEscrowDetail): boolean {
    if (escrow.return_order_sn_list?.length) return true;
    if (!details) return false;

    if (details.orderStatus && CANCELLED_OR_RETURNED_STATUSES.has(details.orderStatus.toUpperCase())) {
      return true;
    }

    return Boolean(details.cancelBy || details.cancelReason);
  }

  private async buildOrdersReport(data: GetOrderList): Promise<OrdersReportResponseDTO> {
    const ordersList = await this.ordersService.getOrderList(data);

    if (!ordersList.order_list?.length) {
      throw new NotFoundException('Nenhum pedido encontrado');
    }

    const ordersIdList = ordersList.order_list.map((order) => order.order_sn);
    const [escrowDetails, orderDetailsInfoByOrderSn] = await Promise.all([
      this.getEscrowDetailsBatch({
        userId: data.userId,
        shopId: data.shopId,
        order_ids: ordersIdList,
      }),
      this.getOrderDetailsInfo(data, ordersIdList),
    ]);

    // No modo "Meus pedidos" a listagem da Shopee traz todos os status,
    // inclusive UNPAID. A ausência de escrow indica pedido não pago, então
    // essa página pode ficar vazia sem erro (a paginação continua disponível).
    if (!escrowDetails.length && !data.my_orders) {
      throw new NotFoundException('Detalhes do pagamento dos pedidos não encontrados');
    }

    const approvedEscrowDetails = data.my_orders
      ? escrowDetails.filter(
          (escrow) => !this.isCancelledOrReturnedOrder(orderDetailsInfoByOrderSn.get(escrow.order_sn), escrow),
        )
      : escrowDetails;

    const uniqueProductIds = [
      ...new Set<string>(
        approvedEscrowDetails.flatMap((detail) => detail.order_income.items.map((item) => String(item.item_id))),
      ),
    ];

    const products = await this.productsService.getEspecificProductsByIds(data.userId, data.shopId, uniqueProductIds);

    const orderResults = this.calculator.calculateOrdersFromEscrow(approvedEscrowDetails, products);
    const summary = this.calculator.calculateSummary(orderResults);

    const orderResultMap = new Map(orderResults.map((result) => [result.orderSn, result]));

    const reportOrders: OrderReportItemDTO[] = [];

    for (const order of ordersList.order_list) {
      const result = orderResultMap.get(order.order_sn);

      if (!result) {
        // Pedido sem escrow não foi pago (ex.: UNPAID); no modo "Meus pedidos"
        // ele é ignorado, mas os cancelados/devolvidos/reembolsados pagos
        // permanecem pois têm escrow.
        if (data.my_orders) continue;

        throw new NotFoundException(`Detalhes de pagamento não encontrados para o pedido ${order.order_sn}`);
      }

      reportOrders.push({
        order_sn: order.order_sn,
        create_time: orderDetailsInfoByOrderSn.get(order.order_sn)?.createTime ?? null,
        shipping_carrier: orderDetailsInfoByOrderSn.get(order.order_sn)?.shippingCarrier ?? null,
        logistics_channel_id: orderDetailsInfoByOrderSn.get(order.order_sn)?.logisticsChannelId ?? null,
        order_status: order.order_status ?? '',
        payment_method: result.paymentMethod,
        total_amount: this.calculator.fromCents(result.totalAmountCents),
        shipping_paid_by_seller: this.calculator.fromCents(result.shippingFeeCents),
        shopee_commission: this.calculator.fromCents(result.commissionFeeCents),
        total_government_taxes: this.calculator.fromCents(result.totalGovernmentTaxesCents),
        items_cost: result.itemsCostCents !== null ? this.calculator.fromCents(result.itemsCostCents) : null,
        total_cost: result.totalCostCents !== null ? this.calculator.fromCents(result.totalCostCents) : null,
        net_profit_margin: result.netProfitCents !== null ? this.calculator.fromCents(result.netProfitCents) : null,
        margin_percent: result.marginPercent,
        has_partial_cost_data: result.hasPartialCostData,
        items_breakdown: result.itemsBreakdown.map((item) => ({
          item_id: item.itemId,
          item_name: item.itemName,
          sku: item.sku,
          quantity: item.quantity,
          unit_price: this.calculator.fromCents(item.unitPriceCents),
          unit_cost: item.unitCostCents !== null ? this.calculator.fromCents(item.unitCostCents) : null,
          unit_government_taxes:
            item.unitGovernmentTaxesCents !== null ? this.calculator.fromCents(item.unitGovernmentTaxesCents) : null,
          total_government_taxes:
            item.itemGovernmentTaxesCents !== null ? this.calculator.fromCents(item.itemGovernmentTaxesCents) : null,
          revenue: this.calculator.fromCents(item.revenueCents),
          total_cost: item.totalCostCents !== null ? this.calculator.fromCents(item.totalCostCents) : null,
          net_profit: item.netProfitCents !== null ? this.calculator.fromCents(item.netProfitCents) : null,
          is_matched_to_product: item.isMatchedToProduct,
        })),
      });
    }

    return {
      orders: reportOrders,
      summary: this.mapSummary(summary),
      pagination: {
        more: ordersList.more,
        next_cursor: ordersList.next_cursor,
      },
    };
  }

  /**
   * Busca informações complementares dos pedidos nos detalhes da Shopee
   * (data de criação e transportadora). O `get_order_list` não devolve esses
   * campos, por isso consultamos os detalhes em lotes de até 50 pedidos,
   * usando o cache por pedido.
   */
  private async getOrderDetailsInfo(
    data: Pick<GetOrderList, 'userId' | 'shopId'>,
    orderSns: string[],
  ): Promise<Map<string, OrderDetailsInfo>> {
    const infoByOrderSn = new Map<string, OrderDetailsInfo>();

    for (let index = 0; index < orderSns.length; index += constants.SHOPEE_MAX_ORDER_SN_LIST) {
      const chunk = orderSns.slice(index, index + constants.SHOPEE_MAX_ORDER_SN_LIST);

      try {
        const details = await this.ordersService.getOrderDetails({
          userId: data.userId,
          shopId: data.shopId,
          order_id_list: chunk,
        });

        for (const detail of details.order_list) {
          infoByOrderSn.set(detail.order_sn, this.mapOrderDetailsInfo(detail));
        }
      } catch (error) {
        // Esses dados são complementares: uma falha aqui não deve impedir o relatório.
        this.logger.error('API Shopee: falha ao buscar detalhes complementares dos pedidos:\n', error);
      }
    }

    return infoByOrderSn;
  }

  private mapOrderDetailsInfo(detail: ShopeeOrderDetail): OrderDetailsInfo {
    const packages = detail.package_list ?? [];

    const packageCarriers = packages
      .map((pkg) => pkg.shipping_carrier)
      .filter((carrier): carrier is string => typeof carrier === 'string' && carrier.trim().length > 0)
      .map((carrier) => carrier.trim());

    const orderCarrier =
      typeof detail.shipping_carrier === 'string' && detail.shipping_carrier.trim().length > 0
        ? detail.shipping_carrier.trim()
        : null;

    const carriers = packageCarriers.length > 0 ? packageCarriers : orderCarrier ? [orderCarrier] : [];
    const uniqueCarriers = [...new Set(carriers)];

    const logisticsChannelId =
      packages
        .map((pkg) => pkg.logistics_channel_id)
        .filter((channelId): channelId is number => typeof channelId === 'number')[0] ?? null;

    const nonEmptyString = (value: unknown): string | null =>
      typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;

    return {
      createTime: typeof detail.create_time === 'number' ? detail.create_time : null,
      shippingCarrier: uniqueCarriers.length > 0 ? uniqueCarriers.join(' / ') : null,
      logisticsChannelId,
      orderStatus: nonEmptyString(detail.order_status),
      cancelBy: nonEmptyString(detail.cancel_by),
      cancelReason: nonEmptyString(detail.cancel_reason),
    };
  }

  /**
   * Totais do período inteiro (todas as páginas da listagem), usados nos
   * cards, gráficos e rankings. Não retorna a lista de pedidos: ela continua
   * paginada em getOrdersReport.
   */
  async getOrdersTotals(data: GetOrderList): Promise<OrdersTotalsResponseDTO> {
    const cacheKey = cache.ordersTotalsKey({
      userId: data.userId,
      shopId: data.shopId,
      intervalDays: data.interval_days,
      orderStatus: data.my_orders ? 'MY_ORDERS' : (data.order_status ?? ''),
      timeRangeField: data.time_range_field,
    });

    return this.cacheService.getOrSet(cacheKey, cache.ordersReportTTL, () => this.buildOrdersTotals(data));
  }

  private async buildOrdersTotals(data: GetOrderList): Promise<OrdersTotalsResponseDTO> {
    const orderSns = await this.fetchAllOrderSns(data);

    let escrowDetails = await this.getEscrowDetailsBatch({
      userId: data.userId,
      shopId: data.shopId,
      order_ids: orderSns,
    });

    if (data.my_orders) {
      const orderDetailsInfoByOrderSn = await this.getOrderDetailsInfo(data, orderSns);
      escrowDetails = escrowDetails.filter(
        (escrow) => !this.isCancelledOrReturnedOrder(orderDetailsInfoByOrderSn.get(escrow.order_sn), escrow),
      );
    }

    const uniqueProductIds = [
      ...new Set<string>(
        escrowDetails.flatMap((detail) => detail.order_income.items.map((item) => String(item.item_id))),
      ),
    ];

    const products = uniqueProductIds.length
      ? await this.productsService.getEspecificProductsByIds(data.userId, data.shopId, uniqueProductIds)
      : [];

    const orderResults = this.calculator.calculateOrdersFromEscrow(escrowDetails, products);
    const rankings = this.calculator.calculateProductRankings(orderResults, constants.PRODUCT_RANKING_SIZE);

    return {
      summary: this.mapSummary(this.calculator.calculateSummary(orderResults)),
      product_rankings: {
        topSelling: rankings.topSelling.map((item) => this.mapRankItem(item)),
        topProfitable: rankings.topProfitable.map((item) => this.mapRankItem(item)),
      },
    };
  }

  private async fetchAllOrderSns(data: GetOrderList): Promise<string[]> {
    const orderSns: string[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < constants.MAX_ORDER_LIST_PAGES_FOR_TOTALS; page++) {
      const list = await this.ordersService.getOrderList({
        ...data,
        offset: 0,
        page_size: constants.ORDER_LIST_MAX_PAGE_SIZE,
        cursor,
      });

      orderSns.push(...(list.order_list ?? []).map((order) => order.order_sn));

      if (!list.more || !list.next_cursor) return orderSns;
      cursor = list.next_cursor;
    }

    throw new BadRequestException(
      `Período com mais de ${constants.MAX_ORDER_LIST_PAGES_FOR_TOTALS * constants.ORDER_LIST_MAX_PAGE_SIZE} pedidos. Reduza o intervalo ou filtre por status.`,
    );
  }

  private mapSummary(summary: SummaryResult): OrdersReportSummaryDTO {
    return {
      total_orders: summary.totalOrders,
      total_revenue: this.calculator.fromCents(summary.totalRevenueCents),
      total_shipping: this.calculator.fromCents(summary.totalShippingCents),
      total_shopee_commission: this.calculator.fromCents(summary.totalCommissionCents),
      total_items_cost:
        summary.totalItemsCostCents !== null ? this.calculator.fromCents(summary.totalItemsCostCents) : null,
      total_cost: summary.totalCostCents !== null ? this.calculator.fromCents(summary.totalCostCents) : null,
      total_government_taxes: this.calculator.fromCents(summary.totalGovernmentTaxesCents),
      total_net_profit:
        summary.totalNetProfitCents !== null ? this.calculator.fromCents(summary.totalNetProfitCents) : null,
      overall_margin_percent: summary.overallMarginPercent,
      orders_with_missing_cost_data: summary.ordersWithMissingCostData,
      products_with_missing_cost_data: summary.productsWithMissingCostData,
      unmatched_item_skus: summary.unmatchedItemSkus,
    };
  }

  private mapRankItem(item: ProductRankResult): ProductRankItemDTO {
    return {
      item_id: item.itemId,
      name: item.name,
      sku: item.sku,
      quantity: item.quantity,
      revenue: this.calculator.fromCents(item.revenueCents),
      net_profit: this.calculator.fromCents(item.netProfitCents),
    };
  }

  async getEscrowDetailsBatch(data: GetOrderEscrowDetails): Promise<OrderEscrowDetail[]> {
    const uniqueOrderIds = [...new Set(data.order_ids)];

    if (uniqueOrderIds.length === 0) return [];

    const keyByOrderId = new Map(
      uniqueOrderIds.map((orderId) => [orderId, cache.shopeeEscrowDetailKey(data.userId, data.shopId, orderId)]),
    );
    const orderIdByKey = new Map([...keyByOrderId].map(([orderId, key]) => [key, orderId]));

    const escrowByKey = await this.cacheService.getManyOrSet<OrderEscrowDetail>(
      [...keyByOrderId.values()],
      cache.shopeeEscrowDetailTTL,
      async (missingKeys) => {
        const loaded = new Map<string, OrderEscrowDetail>();

        for (let index = 0; index < missingKeys.length; index += constants.SHOPEE_MAX_ORDER_SN_LIST) {
          const chunk = missingKeys.slice(index, index + constants.SHOPEE_MAX_ORDER_SN_LIST);

          const details = await this.fetchEscrowDetailsBatch({
            userId: data.userId,
            shopId: data.shopId,
            order_ids: chunk.map((key) => orderIdByKey.get(key)!),
          });

          for (const detail of details) {
            loaded.set(cache.shopeeEscrowDetailKey(data.userId, data.shopId, detail.order_sn), detail);
          }
        }

        return loaded;
      },
    );

    const details: OrderEscrowDetail[] = [];

    for (const orderId of uniqueOrderIds) {
      const detail = escrowByKey.get(keyByOrderId.get(orderId)!);
      if (detail) details.push(detail);
    }

    return details;
  }

  private async fetchEscrowDetailsBatch(data: GetOrderEscrowDetails): Promise<OrderEscrowDetail[]> {
    const cachedTokenAndShopId = await this.shopeeTokenService.getValidAccessToken(data.userId, data.shopId);

    const signedUrl = this.shopeeAuthService.generateSignedUrl({
      path: this.getEscrowDetailsBatchPath,
      accessToken: cachedTokenAndShopId.access_token,
      shopId: Number(cachedTokenAndShopId.external_shop_id),
    });

    const encodeUrl = encodeURI(signedUrl);

    const response = await fetch(encodeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_sn_list: data.order_ids }),
    });

    if (!response.ok) {
      this.logger.error('API Shopee: falha ao buscar detalhes do pagamento do pedido: \n', response);
      throw new HttpException(`API Shopee: ${response.statusText}`, response.status, {
        cause: new Error(response.statusText),
      });
    }

    const ordersEscrowDetails: { response?: EscrowDetailBatchResponse[]; error?: string; message?: string } =
      await response.json();

    if (ordersEscrowDetails.error) {
      this.logger.error(
        'API Shopee: falha ao buscar detalhes do pagamento do pedido. \n',
        `API Shopee respondeu: ${ordersEscrowDetails.error} \n ${ordersEscrowDetails.message}`,
      );
      throw new HttpException(`API Shopee: ${ordersEscrowDetails.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return ordersEscrowDetails.response!.map((entry) => entry.escrow_detail);
  }
}
