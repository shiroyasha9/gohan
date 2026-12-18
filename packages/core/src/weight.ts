const EMA_ALPHA = 0.1;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface WeightAnalysis {
  changeRateKgPerWeek: number | null;
  trend: Array<{ date: string; kg: number }>;
  trendRaw: number[];
}

// Series must hold one entry per consecutive date. Weigh-ins are linearly
// interpolated across gaps, then smoothed with an EMA.
export function weightAnalysis(
  series: Array<{ date: string; weightKg: number | null }>
): WeightAnalysis {
  const weighIns = series.flatMap((d, i) =>
    d.weightKg === null ? [] : [{ index: i, kg: d.weightKg }]
  );
  const first = weighIns[0];
  const last = weighIns.at(-1);
  if (!(first && last)) {
    return { trend: [], trendRaw: [], changeRateKgPerWeek: null };
  }

  const interpolated: number[] = [];
  for (let w = 0; w < weighIns.length - 1; w++) {
    const a = weighIns[w];
    const b = weighIns[w + 1];
    if (!(a && b)) {
      continue;
    }
    const span = b.index - a.index;
    for (let i = 0; i < span; i++) {
      interpolated.push(a.kg + ((b.kg - a.kg) * i) / span);
    }
  }
  interpolated.push(last.kg);

  const trendRaw: number[] = [];
  for (const kg of interpolated) {
    const prev = trendRaw.at(-1);
    trendRaw.push(prev === undefined ? kg : prev + EMA_ALPHA * (kg - prev));
  }

  const trend = trendRaw.map((kg, i) => {
    const entry = series[first.index + i];
    return { date: entry?.date ?? "", kg: round2(kg) };
  });

  const spanDays = last.index - first.index;
  const firstTrend = trendRaw[0];
  const lastTrend = trendRaw.at(-1);
  const changeRateKgPerWeek =
    spanDays > 0 && firstTrend !== undefined && lastTrend !== undefined
      ? round2(((lastTrend - firstTrend) / spanDays) * 7)
      : null;

  return { trend, trendRaw, changeRateKgPerWeek };
}
