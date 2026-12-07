import { constants } from 'src/configs/constants.config';

export interface TimeRange {
  timestampFrom: number;
  timestampTo: number;
}

/**
 * Divide o intervalo solicitado em janelas de até 15 dias (limite da API da
 * Shopee para `get_order_list`). As janelas são retornadas da mais recente para
 * a mais antiga.
 */
export function getTimeRanges(daysAgo = constants.MAX_TIME_INTERVAL_ORDERS): TimeRange[] {
  const maxDay = constants.MAX_TIME_INTERVAL_ORDERS;
  const dayInSeconds = constants.DAY_IN_SECONDS;
  const totalDays = Math.max(1, Math.ceil(daysAgo));

  const now = Math.floor(Date.now() / 1000);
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
