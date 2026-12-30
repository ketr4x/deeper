export const MAX_DEPTH = 1000;
// 4^-z has at most 2z decimal places. Fixed-point integers represent every
// subdivision and legacy hundredth exactly, including mixed-depth batches.
const places = MAX_DEPTH * 2;
export const UNITS_PER_CREDIT = 10n ** BigInt(places);
export function pixelUnits(z: number) {
  if (!Number.isInteger(z) || z < 0 || z > MAX_DEPTH) throw new RangeError('Invalid pixel depth');
  return UNITS_PER_CREDIT >> BigInt(z * 2);
}
export function strokeUnits(cells: readonly { z: number }[]) {
  return cells.reduce((sum, cell) => sum + pixelUnits(cell.z), 0n);
}
export function refillTicks(units: bigint) {
  return units <= 0n ? 0 : Number((units + UNITS_PER_CREDIT - 1n) / UNITS_PER_CREDIT);
}

// Keep short values compatible with older clients. Longer decimals must travel
// as strings so JSON never rounds a tiny charge or a nearly full balance.
export type Credits = number | string;
export function credits(units: bigint): Credits {
  const whole = units / UNITS_PER_CREDIT;
  const fraction = units % UNITS_PER_CREDIT;
  if (!fraction) return Number(whole);
  const padded = fraction.toString().padStart(places, '0');
  let end = places;
  while (padded[end - 1] === '0') end--;
  const digits = padded.slice(0, end);
  const value = whole + '.' + digits;
  return digits.length <= 6 ? Number(value) : value;
}
export function creditUnits(value: Credits) {
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value) * UNITS_PER_CREDIT;
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole + fraction.padEnd(places, '0'));
}
export function formatCredits(value: Credits) {
  const decimal = String(value);
  const [whole, fraction = ''] = decimal.split('.');
  if (whole === '0' && fraction.startsWith('000') && /[1-9]/.test(fraction)) return '<0.001';
  return fraction.length <= 6 ? decimal : whole + '.' + fraction.slice(0, 4) + '…';
}
export function creditLabel(value: Credits) {
  return formatCredits(value) + (value === 1 ? ' credit' : ' credits');
}
const prices = new Map<number, Credits>();
export function pixelPrice(z: number) {
  if (!prices.has(z)) prices.set(z, credits(pixelUnits(z)));
  return prices.get(z)!;
}
