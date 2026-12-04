// Round axis maximum so 4 equal steps land on "nice" values (1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10^k),
// e.g. 3.876 → 4.000 (ticks 1k/2k/3k/4k) instead of 978 / 1.9k / 2.9k / 3.9k.
export function niceMax(max, steps = 4) {
  if (!(max > 0)) return 1;
  const raw = max / steps;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * mag).find((s) => s >= raw - 1e-9);
  return step * steps;
}
