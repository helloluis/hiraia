import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, InteractionManager } from 'react-native';
import type { Language } from '@hiraia/shared';

import { hasActiveAssetTransfer, subscribeAssetDownloads } from '../../engine/modelDownload';
import { imageDownloadStatus, subscribeImageDownloads } from '../../images/installer';
import { useCardStore } from '../../store/cardStore';
import { useEngineStore } from '../../store/engineStore';
import { voiceEvent } from './diagnostics';
import { allowLessonPreparation } from './lessonAudio';
import { canPrepareSpeech, closeVoice, initialize, inspectDownloads, onVoiceMemoryPressure, preferVoice, warmPiper } from './runtime';

const languageHint = 'hiraia.last-voice-language.v1';
const retryDelays = [5000, 15000, 45000];

/** Owns only speculative work. The foreground playback path can always request the voice. */
export function startVoiceWarmup() {
  let stopped = false;
  let foreground = AppState.currentState === 'active';
  let hint: Language = 'tagalog';
  let pressure = false;
  let previous = '';
  let attempt = 0;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pressureTimer: ReturnType<typeof setTimeout> | undefined;
  let interaction: ReturnType<typeof InteractionManager.runAfterInteractions> | undefined;
  let savedHint: Language | null = null;

  const cancelTimer = () => {
    clearTimeout(timer);
    interaction?.cancel();
    interaction = undefined;
  };

  function update() {
    if (stopped) return;
    const engine = useEngineStore.getState();
    const language = engine.language || hint;
    const imagePhase = imageDownloadStatus().phase;
    const busy = useCardStore.getState().asking ||
      (engine.readyStage !== 'idle' && engine.readyStage !== 'done') ||
      hasActiveAssetTransfer() || imagePhase === 'downloading' || imagePhase === 'installing';
    if (engine.language && engine.language !== savedHint) {
      savedHint = hint = engine.language;
      void AsyncStorage.setItem(languageHint, hint).catch(() => {});
    }
    const reason = !foreground ? 'background' : pressure ? 'memory' : busy ? 'tutor_or_download' :
      language === 'cebuano' ? 'unvoiced_language' : 'idle';
    const state = language + ':' + reason;
    if (state === previous) return;
    previous = state;
    preferVoice(language);
    const mine = ++revision;
    attempt = 0;
    cancelTimer();
    allowLessonPreparation(false);
    if (reason !== 'idle') {
      // Android suspends JS timers in the background. Queue the release before
      // returning from this lifecycle callback, behind any active native request.
      void closeVoice(true).catch(() => {});
      voiceEvent('silent_voice_suspended', { reason, language });
      return;
    }
    const current = () => !stopped && revision === mine;
    const retry = () => {
      if (current() && attempt < retryDelays.length) timer = setTimeout(run, retryDelays[attempt++]);
    };
    const run = () => {
      if (!current()) return;
      // Both the app's first paint and in-progress navigation/lesson interactions take priority.
      interaction = InteractionManager.runAfterInteractions(() => {
        if (!current()) return;
        allowLessonPreparation(true);
        void (async () => {
          if (!(await canPrepareSpeech('model')) || !current()) { retry(); return; }
          voiceEvent('silent_voice_warming', { language });
          await Promise.all([initialize(), inspectDownloads(), warmPiper(language)]);
          if (current()) allowLessonPreparation(true);
        })().catch(error => {
          voiceEvent('silent_voice_warm_failed', { language, error: String(error) });
          retry();
        });
      });
    };
    timer = setTimeout(run, 160);
  }

  const activity = AppState.addEventListener('change', next => { foreground = next === 'active'; update(); });
  const memory = onVoiceMemoryPressure(() => {
    pressure = true;
    update();
    clearTimeout(pressureTimer);
    pressureTimer = setTimeout(() => { pressure = false; update(); }, 30000);
  });
  const unsubs = [useEngineStore.subscribe(update), useCardStore.subscribe(update),
    subscribeAssetDownloads(update), subscribeImageDownloads(update)];
  void AsyncStorage.getItem(languageHint).then(last => {
    if (!savedHint && (last === 'english' || last === 'tagalog' || last === 'cebuano')) hint = last;
  }).catch(() => {}).finally(update);
  return () => {
    stopped = true;
    cancelTimer();
    clearTimeout(pressureTimer);
    activity.remove();
    memory?.remove();
    unsubs.forEach(unsubscribe => unsubscribe());
    allowLessonPreparation(false);
    void closeVoice(true).catch(() => {});
  };
}
