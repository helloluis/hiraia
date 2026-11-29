import Constants from 'expo-constants';
const RC=Constants.expoConfig?.extra?.voiceReleaseCandidate === true;
/** Android and ChromeOS include English; other voices install when selected. */
export const isBundledVoice = (id: string): boolean => id === 'en' || (RC && id === 'tl');
export function bundledVoiceModule(id: string): number {
  if (id === 'en') return require('../../assets/voices/en/model.onnx');
  if(RC && id === 'tl') return require('../../assets/voices/tl/model.onnx');
  throw new Error(`No bundled voice for ${id}`);
}
