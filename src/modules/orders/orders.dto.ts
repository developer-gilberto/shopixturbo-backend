import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { constants } from 'src/configs/constants.config';
import { OrderStatus, TimeRangeField } from './orders.enum';

export class OrdersListDTO {
  @ApiProperty({ example: 0, description: 'Offset para paginação' })
  @IsInt()
  @Min(0)
  @Transform(({ value }) => Number(value))
  offset: number;

  @ApiProperty({ example: 20, description: 'Quantidade de itens por página (1-100)' })
  @IsInt()
  @Min(1)
  @Max(100)
  @Transform(({ value }) => Number(value))
  page_size: number;

  @ApiPropertyOptional({
    example: '3',
    description:
      'Cursor da próxima página (valor de pagination.next_cursor da resposta anterior). Enviado à API da Shopee como cursor.',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({
    enum: OrderStatus,
    example: OrderStatus.READY_TO_SHIP,
    description: 'Filtrar por status do pedido. Omitido no filtro "Pagamento aprovado" (my_orders=true).',
  })
  @ValidateIf((dto: OrdersListDTO) => !dto.my_orders)
  @IsEnum(OrderStatus)
  order_status?: OrderStatus;

  @ApiPropertyOptional({
    example: true,
    description:
      'Filtro "Pagamento aprovado" (my_orders=true): total de pedidos pagos no período, exceto cancelados ou devolvidos/reembolsados, sem filtro de status na Shopee e enviando somente os parâmetros obrigatórios (time_range_field, time_from, time_to e page_size) na primeira página. Pedidos sem escrow (não pagos) ou com cancelamento/devolução são excluídos do relatório.',
  })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  my_orders?: boolean;

  @ApiProperty({
    enum: TimeRangeField,
    example: TimeRangeField.CREATE_TIME,
    description: 'Campo de tempo para filtrar',
  })
  @IsEnum(TimeRangeField)
  time_range_field: TimeRangeField;

  @ApiProperty({
    example: 7,
    description:
      'Intervalo em dias para filtrar por tempo (1-30). Acima de 15 dias a consulta é dividida em janelas de até 15 dias para respeitar o limite da API da Shopee.',
  })
  @IsInt()
  @Min(1)
  @Max(constants.MAX_ORDER_INTERVAL_DAYS)
  @Transform(({ value }) => Number(value))
  interval_days: number;
}

export class OrdersDetailsDTO {
  @ApiProperty({
    example: ['260426RTQ27DRJ', '260426RTQ27DRH'],
    description: 'Lista de IDs dos pedidos (máximo 50)',
  })
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') return [];
      return trimmed.includes(',')
        ? trimmed
            .split(',')
            .map((v: string) => v.trim())
            .filter((v: string) => v !== '')
        : [trimmed];
    }
    if (Array.isArray(value)) {
      return value.map((v: unknown) => (typeof v === 'string' ? v.trim() : v)).filter((v: unknown) => v !== '');
    }
    return value;
  })
  @IsArray({ message: 'order_id_list deve ser um array de strings.' })
  @ArrayNotEmpty({ message: 'Você deve enviar pelo menos um order_id.' })
  @ArrayMaxSize(50, { message: 'Você pode enviar no máximo 50 order_id.' })
  @IsString({ each: true, message: 'Todos os order_id devem ser strings.' })
  @MinLength(1, { each: true, message: 'Os order_id não podem ser strings vazias.' })
  order_id_list: string[];
}

export class OrderListItemDTO {
  @ApiProperty({ example: '260426RTQ27DRJ' })
  order_sn: string;

  @ApiProperty({ example: '' })
  booking_sn: string;
}

export class OrderListResponseDTO {
  @ApiProperty({ example: false })
  more: boolean;

  @ApiProperty({ example: '20' })
  next_cursor: string;

  @ApiProperty({ type: [OrderListItemDTO] })
  order_list: OrderListItemDTO[];
}
