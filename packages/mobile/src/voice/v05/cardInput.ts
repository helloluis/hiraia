/** Card layout whitespace is not a spoken control character. Keep the frozen
 * frontend strict: adapt only CR/LF/tab layout at the full-app input boundary.
 * Plain heard text, punctuation, numbers and pronunciation policy are unchanged. */
export function cardSpeechInput(text: string): string {
  return text.replace(/[ \t]*[\r\n\t][ \t\r\n]*/g, ' ');
}
