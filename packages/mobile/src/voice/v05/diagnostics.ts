// Bounded, local RC diagnostics. No card text, names, recordings or automatic upload.
type Value = string | number | boolean | null;
type Event = { at: string; event: string; detail: Record<string, Value> };
const events: Event[] = [];
export function voiceEvent(event: string, detail: Record<string, Value> = {}) {
  const bounded = Object.fromEntries(Object.entries(detail).slice(0, 16).map(([k,v]) =>
    [k, typeof v === 'string' ? v.slice(0, 500) : v]));
  const row = { at: new Date().toISOString(), event, detail: bounded };
  events.push(row);
  while (events.length > 64) events.shift();
  console.log('[voice-rc]', JSON.stringify(row));
}
export function voiceEvents() { return events.map(e => ({...e,detail:{...e.detail}})); }
export function inputDiagnostic(text: string) {
  let hash = 2166136261;
  for (let i=0;i<text.length;i++) hash = Math.imul(hash ^ text.charCodeAt(i),16777619);
  return { characters: text.length, layoutBreaks: (text.match(/[\r\n\t]/g) ?? []).length,
    inputFingerprint: 'fnv1a32:'+(hash>>>0).toString(16).padStart(8,'0') };
}
