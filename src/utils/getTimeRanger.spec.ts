import { getStartOfDaySeconds, getStartOfNextDaySeconds, getTimeRanges } from './getTimeRanger';

const DAY_IN_SECONDS = 60 * 60 * 24;

describe('getTimeRanges', () => {
  describe('"hoje" (1 dia)', () => {
    it('vai do início do dia ao início do dia seguinte em America/Sao_Paulo', () => {
      // 08/12/2026 22:17 UTC = 08/12/2026 19:17 em São Paulo.
      const now = Date.UTC(2026, 11, 8, 22, 17) / 1000;

      expect(getTimeRanges(1, now)).toEqual([
        {
          // 08/12/2026 00:00 em São Paulo = 03:00 UTC.
          timestampFrom: Date.UTC(2026, 11, 8, 3, 0) / 1000,
          // 09/12/2026 00:00 em São Paulo = 03:00 UTC.
          timestampTo: Date.UTC(2026, 11, 9, 3, 0) / 1000,
        },
      ]);
    });

    it('usa o dia local mesmo quando o UTC já virou o dia', () => {
      // 09/12/2026 02:00 UTC = 08/12/2026 23:00 em São Paulo.
      const now = Date.UTC(2026, 11, 9, 2, 0) / 1000;

      expect(getTimeRanges(1, now)).toEqual([
        {
          timestampFrom: Date.UTC(2026, 11, 8, 3, 0) / 1000,
          timestampTo: Date.UTC(2026, 11, 9, 3, 0) / 1000,
        },
      ]);
    });

    it('não retorna uma janela invertida logo após a meia-noite', () => {
      // 09/12/2026 00:01 em São Paulo.
      const now = Date.UTC(2026, 11, 9, 3, 1) / 1000;
      const [range] = getTimeRanges(1, now);

      expect(range.timestampFrom).toBeLessThanOrEqual(range.timestampTo);
    });
  });

  describe('demais intervalos', () => {
    it('mantém a janela rolante para 7 dias', () => {
      const now = Date.UTC(2026, 11, 8, 22, 0) / 1000;

      expect(getTimeRanges(7, now)).toEqual([{ timestampFrom: now - 7 * DAY_IN_SECONDS, timestampTo: now }]);
    });

    it('divide 30 dias em duas janelas de até 15 dias', () => {
      const now = Date.UTC(2026, 11, 8, 22, 0) / 1000;

      expect(getTimeRanges(30, now)).toEqual([
        { timestampFrom: now - 15 * DAY_IN_SECONDS, timestampTo: now },
        { timestampFrom: now - 30 * DAY_IN_SECONDS, timestampTo: now - 15 * DAY_IN_SECONDS },
      ]);
    });
  });
});

describe('getStartOfDaySeconds', () => {
  it('calcula a meia-noite local para o fuso padrão', () => {
    // 08/12/2026 15:30 UTC = 08/12/2026 12:30 em São Paulo.
    const instant = Date.UTC(2026, 11, 8, 15, 30) / 1000;

    expect(getStartOfDaySeconds(instant)).toBe(Date.UTC(2026, 11, 8, 3, 0) / 1000);
  });
});

describe('getStartOfNextDaySeconds', () => {
  it('calcula a meia-noite do dia seguinte no fuso padrão', () => {
    // 31/12/2026 22:00 UTC = 31/12/2026 19:00 em São Paulo.
    const instant = Date.UTC(2026, 11, 31, 22, 0) / 1000;

    expect(getStartOfNextDaySeconds(instant)).toBe(Date.UTC(2027, 0, 1, 3, 0) / 1000);
  });
});
