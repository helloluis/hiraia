/**
 * The read-aloud speaker, wired up: `BandSpeaker`/`Speaker` from CardFrame are the printed
 * furniture, this holds the speech state.
 *
 * Pass `variant="band"` to print it in the card's index-band stamp disc (where the cat used
 * to sit), or the default to put it on the ticket's ledge line at the bottom-right.
 */
import { createContext, useContext, useEffect } from 'react';
import { primeLessonAudio } from '../../voice/v05/lessonAudio';
import { cardText, getCard } from '../../data/cards';
import { Alert } from 'react-native';

import type { Language } from '@hiraia/shared';

import { uiStrings } from '../../config/strings';
import { canSpeak, useSpeech, useVoiceAvailable } from '../../speech';
import { BandSpeaker, Speaker } from './CardFrame';

export const PrepareCardSpeech = createContext<'visible' | 'next' | 'off' | null>(null);

export function prepareFactVoice(cardId: string, language: Language, priority: number) {
  const fact = getCard(cardId);
  if (!fact) return;
  return primeLessonAudio(cardText(fact, language), language, {
    cardId, field: 'body', originalText: cardText(fact, language, true),
  }, priority);
}

export function CardSpeaker({
  text,
  cardId,
  originalText,
  language,
  variant = 'ticket',
  onAudioStart,
}: {
  text: string;
  cardId?: string;
  originalText?: string;
  language: Language;
  /** 'band' prints it in the index-band stamp disc; 'ticket' beside the gold ticket. */
  variant?: 'band' | 'ticket' | 'reading';
  /**
   * Fires when sound actually starts — seconds after the tap on a slow phone. CardPage
   * keys the reading guide's sweep to it so the gold marker moves with the voice, not
   * with the silence before it.
   */
  onAudioStart?: () => void;
}) {
  const prepare = useContext(PrepareCardSpeech);
  const t = uiStrings(language);
  const { phase, toggle, stop } = useSpeech();
  const voiceReady = useVoiceAvailable(language);

  useEffect(() => {
    if (!prepare || prepare === 'off' || !voiceReady) return;
    const context = cardId && originalText !== undefined ? {cardId, field:'body' as const, originalText} : undefined;
    const primary = primeLessonAudio(text, language, context, prepare === 'visible' ? 0 : 1);
    const alternate = prepare === 'visible' && cardId && language !== 'cebuano'
      ? prepareFactVoice(cardId, language === 'english' ? 'tagalog' : 'english', 2)
      : undefined;
    return () => { primary(); alternate?.(); };
  }, [prepare, voiceReady, text, language, cardId, originalText]);

  useEffect(() => { if (prepare === 'off' || prepare === 'next') stop(); }, [prepare, stop]);
  useEffect(() => () => stop(), [language, cardId, text, stop]);

  // No voice trained for this language yet — render nothing rather than a button that
  // speaks in a different narrator's voice. Hooks run first so the order stays stable.
  if (!canSpeak(language) || !voiceReady) return null;

  const press = () =>
    toggle(text, language, {
      onStart: onAudioStart,
      cardContext: cardId && originalText !== undefined ? {cardId,field:'body',originalText} : undefined,
      onError: () =>
        Alert.alert(t.speech.failedTitle, t.speech.failedBody, [{ text: t.speech.dismiss }]),
    });
  const label = phase !== 'idle' ? t.speech.stop : t.speech.listen;
  if (variant === 'band' || variant === 'reading') {
    return <BandSpeaker reading={variant==='reading'} phase={phase} accessibilityLabel={label} onPress={press} />;
  }
  return <Speaker speaking={phase !== 'idle'} accessibilityLabel={label} onPress={press} />;
}
