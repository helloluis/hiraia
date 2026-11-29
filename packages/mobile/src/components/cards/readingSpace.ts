/** Native measurements, not estimates from character counts. All units are dp. */
export const readingSizes = [20, 22, 24] as const;
export type ReadingSize = typeof readingSizes[number];
export type TextMeasure = { height: number; lines: number };
export type ReadingMeasures = Partial<Record<ReadingSize, TextMeasure>>;

export function chooseReadingSize(measured: ReadingMeasures, available: number, illustrated: boolean): ReadingSize {
  const baseline = measured[20];
  if (illustrated || !baseline || baseline.lines === 0 || !Number.isFinite(available)) return 20;
  // Very short copy gets a modest increase, never a billboard-sized sentence.
  const ceiling = baseline.lines <= 3 ? 22 : 24;
  let chosen: ReadingSize = 20;
  for (const size of readingSizes) {
    const candidate = measured[size];
    if (size <= ceiling && candidate && candidate.lines > 0 && candidate.height <= available) chosen = size;
  }
  // Insufficient space means scrolling at the readable baseline, never shrinking.
  return chosen;
}

export function readingBodySpace(minimumHeight: number, padding: number, heading: number, choices: number) {
  // Card's bottom margin3, borders1+3, padding, heading margin12, body margin15.
  return Math.max(0, minimumHeight - 3 - 4 - 2 * padding - heading - 12 - choices - 15);
}
