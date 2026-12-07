import { constants } from 'src/configs/constants.config';

export interface TimeRange {
  timestampFrom: number;
  timestampTo: number;
}

/**
 * Divide o intervalo solicitado em janelas de até 15 dias (limite da API da
 * Shopee para `get_order_list`). As janelas são retornadas da mais recente para
 * a mais antiga.
 *
 * `nowSeconds` permite ancorar as janelas em um bucket de cache, mantendo as
 * URLs e as chaves de cache estáveis durante o período de reutilização.
 */
export function getTimeRanges(
  daysAgo = constants.MAX_TIME_INTERVAL_ORDERS,
  nowSeconds = Math.floor(Date.now() / 1000),
): TimeRange[] {
  const maxDay = constants.MAX_TIME_INTERVAL_ORDERS;
  const dayInSeconds = constants.DAY_IN_SECONDS;
  const totalDays = Math.max(1, Math.ceil(daysAgo));

  const now = nowSeconds;
  const ranges: TimeRange[] = [];

  let timestampTo = now;
  let remainingDays = totalDays;

  while (remainingDays > 0) {
    const windowDays = Math.min(remainingDays, maxDay);
    const timestampFrom = timestampTo - windowDays * dayInSeconds;

    ranges.push({ timestampFrom, timestampTo });

    timestampTo = timestampFrom;
    remainingDays -= windowDays;
  }

  return ranges;
}
