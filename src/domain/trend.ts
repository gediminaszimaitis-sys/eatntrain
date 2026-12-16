/** Exponentially smoothed trend (alpha 0.2); the first value starts the trend. */
export function smoothTrend(values: readonly number[], alpha = 0.2): number[] {
  const out: number[] = [];
  values.forEach((v, i) => out.push(i === 0 ? v : alpha * v + (1 - alpha) * out[i - 1]));
  return out;
}

/** Change of the trend over the last `days` points (or fewer if not enough data). */
export function trendChange(trend: readonly number[], days: number): number {
  if (trend.length < 2) return 0;
  const from = Math.max(0, trend.length - 1 - days);
  return trend[trend.length - 1] - trend[from];
}

/** Trend for a series with gaps: `null` before the first value, carried forward over missing days. */
export function trendSeries(values: readonly (number | null)[], alpha = 0.2): (number | null)[] {
  let last: number | null = null;
  return values.map((v) => {
    if (v !== null) last = last === null ? v : alpha * v + (1 - alpha) * last;
    return last;
  });
}
