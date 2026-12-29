import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OrdersTotalsQueryDTO } from '../orders-report/orders-report.dto';
import { OrdersListDTO } from './orders.dto';
import { OrderStatus, TimeRangeField } from './orders.enum';

const baseQuery = {
  offset: '0',
  page_size: '20',
  time_range_field: TimeRangeField.CREATE_TIME,
  interval_days: '1',
};

describe('OrdersListDTO', () => {
  it('aceita order_status sem my_orders (modo padrão)', async () => {
    const dto = plainToInstance(OrdersListDTO, {
      ...baseQuery,
      order_status: OrderStatus.READY_TO_SHIP,
    });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.my_orders).toBeUndefined();
  });

  it('aceita my_orders=true sem order_status (modo "Meus pedidos")', async () => {
    const dto = plainToInstance(OrdersListDTO, { ...baseQuery, my_orders: 'true' });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.my_orders).toBe(true);
  });

  it('rejeita requisições sem order_status nem my_orders', async () => {
    const dto = plainToInstance(OrdersListDTO, baseQuery);

    expect(await validate(dto)).not.toHaveLength(0);
  });

  it('aplica a mesma regra em OrdersTotalsQueryDTO', async () => {
    const valid = plainToInstance(OrdersTotalsQueryDTO, {
      time_range_field: TimeRangeField.CREATE_TIME,
      interval_days: '1',
      my_orders: 'true',
    });
    const invalid = plainToInstance(OrdersTotalsQueryDTO, {
      time_range_field: TimeRangeField.CREATE_TIME,
      interval_days: '1',
    });

    expect(await validate(valid)).toHaveLength(0);
    expect(await validate(invalid)).not.toHaveLength(0);
  });
});
