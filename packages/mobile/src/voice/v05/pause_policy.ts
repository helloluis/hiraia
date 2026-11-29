export type Phrase = { text: string; pauseAfterMs: number };
/** Global weak-punctuation rule. Never merge across sentence punctuation. */
export function coalesceShortFragments(parts: readonly Phrase[]): Phrase[] {
  const output: Phrase[] = [];
  for (let i = 0; i < parts.length; i++) {
    let part = { ...parts[i]! };
    while (i + 1 < parts.length && /[,;:]\s*$/.test(part.text)
      && (part.text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).length === 1) {
      const next = parts[++i]!;
      part = { text: `${part.text} ${next.text}`, pauseAfterMs: next.pauseAfterMs };
    }
    output.push(part);
  }
  return output;
}
