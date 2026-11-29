import type { Language } from '@hiraia/shared';

import { LANGUAGE_OPTIONS } from '../config/languages';

// Reviewed greetings only for enabled, genuinely shipped UI languages. A future
// edition/language still needs its own greeting review before joining this cycle.
const greetings: Partial<Record<Language, string>> = {
  tagalog: 'Kumusta', english: 'Hello', cebuano: 'Maayong adlaw',
};
export function greetingWords(language: Language | null): string[] {
  const available = LANGUAGE_OPTIONS.filter(option => !option.comingSoon && greetings[option.lang]);
  const ordered = [...available.filter(option => option.lang === language),
    ...available.filter(option => option.lang !== language)];
  return ordered.map(option => greetings[option.lang]!);
}
// A 3.2-second cycle: hold 2560ms, fade out 320ms, replace while invisible,
// fade in 320ms. Only opacity is animated, entirely by the native driver.
export function startGreetingCycle({ count, show, fade, later }: {
  count: number;
  show: (index: number) => void;
  fade: (opacity: number, ms: number, done: () => void) => () => void;
  later: (fn: () => void, ms: number) => () => void;
}): () => void {
  let stopped = false, index = 0;
  let cancelWait = () => {}, cancelFade = () => {};
  const hold = () => {
    cancelWait = later(() => {
      if (stopped) return;
      cancelFade = fade(0, 320, () => {
        if (stopped) return;
        index = (index + 1) % count; show(index);
        // Let React commit the replacement before starting its native fade-in.
        cancelWait = later(() => {
          if (stopped) return;
          cancelFade = fade(1, 320, () => { if (!stopped) hold(); });
        }, 16);
      });
    }, 2560);
  };
  hold();
  return () => { stopped = true; cancelWait(); cancelFade(); };
}
