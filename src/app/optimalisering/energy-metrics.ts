export const monthNames = ["Januar", "Februar", "Mars", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Desember"];
export function numberFromInput(raw: string) {
  const clean = raw.trim().replace(/[ \u00a0\u202f]/g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : NaN;
}
export function energyMetrics(values: number[], area: number, year: number, monthly: boolean) {
  if (!Number.isFinite(area) || area <= 0 || !Number.isInteger(year) || year < 1900 || year > 2200 ||
      values.length !== (monthly ? 12 : 1) || values.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const days = Array.from({length: 12}, (_, index) => new Date(Date.UTC(year, index + 1, 0)).getUTCDate());
  const kwh = values.reduce((sum, value) => sum + value, 0);
  const perArea = kwh / area;
  const average = perArea * 1000 / (24 * days.reduce((sum, day) => sum + day, 0));
  if (![kwh, perArea, average].every(Number.isFinite)) return null;
  return { kwh, perArea, average, months: monthly ? values.map((value, index) => ({ name: monthNames[index], kwh: value, average: value / area * 1000 / (24 * days[index]) })) : [] };
}
export function compareEnergy(now: number, prior: number) {
  if (prior <= 0) return null;
  const change = (now / prior - 1) * 100;
  if (!Number.isFinite(change)) return null;
  const level = change <= -25 ? 0 : change <= -15 ? 1 : change < -5 ? 2 : change <= 5 ? 3 : change < 15 ? 4 : change < 25 ? 5 : 6;
  return { change, level };
}
