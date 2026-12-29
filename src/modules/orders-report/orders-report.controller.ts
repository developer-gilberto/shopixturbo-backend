import { Controller, Get, HttpStatus, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import type { TokenPayload } from 'src/common/types/token-payload.type';
import { constants } from 'src/configs/constants.config';
import { OrdersListDTO } from '../orders/orders.dto';
import { GetShopDTO } from '../shops/shops.dto';
import {
  EscrowDetailResponseDTO,
  OrderEscrowDetailsDTO,
  OrdersReportResponseDTO,
  OrdersTotalsQueryDTO,
  OrdersTotalsResponseDTO,
} from './orders-report.dto';
import { OrdersReportService } from './orders-report.service';

@Controller('report')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('jwt')
export class OrdersReportController {
  constructor(private readonly ordersReportService: OrdersReportService) {}

  @Get('orders/:shop_id')
  @ApiResponse({
    status: HttpStatus.OK,
    type: OrdersReportResponseDTO,
    description: 'Gera relatório de custos, impostos e lucros dos pedidos',
  })
  async getOrdersReport(@CurrentUser() user: TokenPayload, @Param() param: GetShopDTO, @Query() query: OrdersListDTO) {
    return await this.ordersReportService.getOrdersReport({
      userId: user.id,
      shopId: param.shop_id,
      offset: query.offset,
      page_size: query.page_size,
      interval_days: query.interval_days,
      order_status: query.order_status,
      my_orders: query.my_orders,
      time_range_field: query.time_range_field,
      cursor: query.cursor,
    });
  }

  @Get('orders/totals/:shop_id')
  @ApiResponse({
    status: HttpStatus.OK,
    type: OrdersTotalsResponseDTO,
    description: 'Totais e rankings de produtos do período inteiro (todas as páginas de pedidos)',
  })
  async getOrdersTotals(
    @CurrentUser() user: TokenPayload,
    @Param() param: GetShopDTO,
    @Query() query: OrdersTotalsQueryDTO,
  ) {
    return await this.ordersReportService.getOrdersTotals({
      userId: user.id,
      shopId: param.shop_id,
      offset: 0,
      page_size: constants.ORDER_LIST_MAX_PAGE_SIZE,
      interval_days: query.interval_days,
      order_status: query.order_status,
      my_orders: query.my_orders,
      time_range_field: query.time_range_field,
    });
  }

  @Get('orders/payment/escrow_detail_batch/:shop_id')
  @ApiResponse({
    status: HttpStatus.OK,
    type: [EscrowDetailResponseDTO],
    description: 'Retorna os detalhes de escrow (financeiro) de pedidos específicos',
  })
  async getEscrowDetailsBatch(
    @CurrentUser() user: TokenPayload,
    @Param() param: GetShopDTO,
    @Query() query: OrderEscrowDetailsDTO,
  ) {
    return await this.ordersReportService.getEscrowDetailsBatch({
      userId: user.id,
      shopId: param.shop_id,
      order_ids: query.order_sn,
    });
  }
}
