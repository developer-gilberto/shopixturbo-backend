import { constants } from 'src/configs/constants.config';

export interface TimeRange {
  timestampFrom: number;
  timestampTo: number;
}

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  formatterCache.set(timeZone, formatter);
  return formatter;
}

function getZonedDateParts(instantSeconds: number, timeZone: string): ZonedDateParts {
  const parts = getFormatter(timeZone).formatToParts(new Date(instantSeconds * 1000));
  const values = new Map(parts.map(({ type, value }) => [type, value]));

  return {
    year: Number(values.get('year')),
    month: Number(values.get('month')),
    day: Number(values.get('day')),
    hour: Number(values.get('hour')),
    minute: Number(values.get('minute')),
    second: Number(values.get('second')),
  };
}

/** Diferença (em segundos) entre o horário de parede do fuso e o UTC. */
function getTimeZoneOffsetSeconds(instantSeconds: number, timeZone: string): number {
  const parts = getZonedDateParts(instantSeconds, timeZone);
  const wallClockAsUtc =
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000;

  return wallClockAsUtc - instantSeconds;
}

/**
 * Timestamp (segundos) do início do dia (00:00) no fuso informado.
 *
 * Diferente de subtrair 24 horas, isso faz com que "hoje" signifique o dia do
 * calendário local, e não uma janela rolante.
 */
function getStartOfLocalDateSeconds(
  instantSeconds: number,
  year: number,
  month: number,
  day: number,
  timeZone: string,
): number {
  const localMidnightAsUtc = Date.UTC(year, month - 1, day) / 1000;
  const offsetAtInstant = getTimeZoneOffsetSeconds(instantSeconds, timeZone);

  // O primeiro cálculo pode cair antes de uma transição de horário de verão;
  // o segundo usa o offset do próprio início do dia.
  const firstGuess = localMidnightAsUtc - offsetAtInstant;

  return localMidnightAsUtc - getTimeZoneOffsetSeconds(firstGuess, timeZone);
}

export function getStartOfDaySeconds(instantSeconds: number, timeZone: string = constants.APP_TIME_ZONE): number {
  const parts = getZonedDateParts(instantSeconds, timeZone);

  return getStartOfLocalDateSeconds(instantSeconds, parts.year, parts.month, parts.day, timeZone);
}

/** Timestamp (segundos) do início do dia seguinte no fuso informado. */
export function getStartOfNextDaySeconds(instantSeconds: number, timeZone: string = constants.APP_TIME_ZONE): number {
  const parts = getZonedDateParts(instantSeconds, timeZone);
  const nextDay = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));

  return getStartOfLocalDateSeconds(
    instantSeconds,
    nextDay.getUTCFullYear(),
    nextDay.getUTCMonth() + 1,
    nextDay.getUTCDate(),
    timeZone,
  );
}

/**
 * Divide o intervalo solicitado em janelas de até 15 dias (limite da API da
 * Shopee para `get_order_list`). As janelas são retornadas da mais recente para
 * a mais antiga.
 *
 * Para `daysAgo = 1` ("hoje") a janela vai do início do dia local
 * (`constants.APP_TIME_ZONE`) ao início do dia seguinte, critério usado pela
 * Shopee para contar pedidos aprovados em um dia. Para os demais intervalos,
 * a janela é rolante (últimas N × 24h).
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

  if (totalDays === 1) {
    const startOfDay = getStartOfDaySeconds(now);
    const startOfNextDay = getStartOfNextDaySeconds(now);

    return [
      {
        timestampFrom: Math.min(startOfDay, startOfNextDay),
        timestampTo: startOfNextDay,
      },
    ];
  }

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
