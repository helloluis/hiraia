import { initializeProfiles, profileTelemetry, profileSnapshot } from '../profiles';
import { telemetryRequest } from '../platform/telemetryRequest';
import { APP_VERSION, APP_BUILD } from '../config/appVersion';
import { HIRAIAPEDIA_VERSION } from '../config/version';
import cardsIndex from '../generated/cardsIndex.generated.json';
import * as Device from 'expo-device';
import { AppState, Platform } from 'react-native';
import { newId, Outbox, supportedAcknowledgements, type Event, type Props } from './core';
import { openRepository, type TelemetryRepository } from './repository';
import { drainTeacherWrites, initTala, setTalaEnabled, teacherTrack } from '../tala';
import { otaTelemetry } from '../updates/ota';
import { assessmentReport, AssessmentReportQueue } from '../assessment/reporting';
import type { AssessmentResult } from '../assessment/types';

// Override at build time for staging. No secret is shipped in the APK.
const ENDPOINT = process.env.EXPO_PUBLIC_TELEMETRY_URL || 'https://hiraia.org/api/telemetry/batch';
const clean = (value: unknown) =>
  String(value ?? 'unknown')
    .replace(/[^a-zA-Z0-9_.:-]/g, '_')
    .slice(0, 100) || 'unknown';
const context: Props = {
  app_version: clean(APP_VERSION),
  build: clean(APP_BUILD),
  hiraiapedia_version: HIRAIAPEDIA_VERSION,
  cards_db_version: cardsIndex.dbVersion,
  android: clean(Platform.Version),
  abi: clean(Device.supportedCpuArchitectures?.[0]),
  ram_gb: Device.totalMemory ? Math.ceil(Device.totalMemory / 1073741824) : 0,
};
let persona: Props = {};
let sessionId = newId();
const launchedAt = Date.now();
let sessionEvent: Event | undefined;
let repository: Promise<TelemetryRepository> | undefined;
let activeRequest: AbortController | undefined;
let enabled = true;
function getRepository(): Promise<TelemetryRepository> {
  if (!repository)
    repository = initializeProfiles()
      .then(() => {
        // Built only now: before profiles load, profileTelemetry() reports Guest, and a joined
        // student's launch would reach their teacher as a phantom Guest tile.
        sessionEvent ??= { ...event('session_started'), occurred_at: launchedAt };
        return openRepository(sessionEvent);
      })
      .catch((error) => {
        repository = undefined;
        throw error;
      });
  return repository;
}
function event(name: string, props: Props = {}, id = newId()): Event {
  // Which over-the-air update this run is on rides only on session_started: one per launch is
  // enough to attribute a session, and every event pays the size caps (1800 server, 1600 Tala).
  const ota: Props =
    name === 'session_started' ? { ota_update_id: otaTelemetry().ota_update_id ?? 'embedded' } : {};
  return {
    id,
    name,
    occurred_at: Date.now(),
    session_id: sessionId,
    props: { ...context, ...profileTelemetry(), ...persona, ...ota, ...props },
  };
}
function retryAfter(value: string | null) {
  if (!value) return 0;
  const seconds = Number(value);
  return Number.isFinite(seconds)
    ? Math.max(0, seconds * 1000)
    : Math.max(0, Date.parse(value) - Date.now()) || 0;
}
const queue = new Outbox(getRepository, async (body) => {
  if (!enabled || AppState.currentState !== 'active' || !ENDPOINT.startsWith('https://'))
    return { ok: false };
  const controller = new AbortController();
  activeRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await telemetryRequest(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...body,
        reporter: {
          app: 'hiraia',
          installation_id: body.installation_id,
          version: clean(APP_VERSION),
        },
      }),
      // Cast: onnxruntime's types drag @types/node into the program, and Node's
      // AbortSignal is not structurally RN's. Same object at runtime either way.
      signal: controller.signal as RequestInit['signal'],
      credentials: 'omit',
    });
    if (!response.ok)
      return { ok: false, retryAfterMs: retryAfter(response.headers.get('retry-after')) };
    // `json()` is typed `unknown` under the stricter typings; the collector answers
    // with these two counters, and a malformed body reads as undefined rather than
    // throwing — the queue only uses them for logging.
    const data = (await response.json()) as {
      acknowledged?: unknown;
      rejected?: unknown;
      assessment_supported?: boolean;
    };
    // An older collector permanently rejects names it does not know. Keep assessment
    // summaries queued until an upgraded collector explicitly confirms schema support.
    return { ok: true, ...supportedAcknowledgements(body.events, data) };
  } finally {
    clearTimeout(timeout);
    if (activeRequest === controller) activeRequest = undefined;
  }
});
const assessmentReports = new AssessmentReportQueue(async (result) => {
  const row = assessmentReport(result, context);
  if (row) await (await getRepository()).stageAssessment(row, result.reporting!.consentEpoch);
});
export function reportAssessmentHistory(history: AssessmentResult[]): void {
  assessmentReports.offer(history);
}
export async function assessmentReportingPolicy() {
  return (await getRepository()).assessmentPolicy();
}
export function track(name: string, props: Props = {}, id?: string): void {
  if (!enabled) return;
  const row = event(name, props, id);
  queue.enqueue([row]);
  teacherTrack([row]);
}
export function trackMany(items: { name: string; props: Props; id?: string }[]): void {
  if (!enabled || !items.length) return;
  const rows = items.map((i) => event(i.name, i.props, i.id));
  queue.enqueue(rows);
  teacherTrack(rows);
}
export { newId };
export function errorCategory(error: unknown): string {
  // Classify locally. Never transmit exception text, paths, URLs, queries or answers.
  const text = error instanceof Error ? error.message.toLowerCase() : '';
  if (/abort|cancel/.test(text)) return 'cancelled';
  if (/md5|hash|integrity|digest|size mismatch/.test(text)) return 'integrity';
  if (/enospc|space|disk|permission/.test(text)) return 'storage';
  if (/http|status/.test(text)) return 'http';
  if (/network|fetch|socket|timeout|timed out|connection|stall/.test(text)) return 'network';
  return 'runtime';
}
let mounted = 0;
/**
 * Starts telemetry and, through initTala(), classroom (Tala) enrolment and sync. `uploads: false`
 * (release-candidate builds) keeps events on the phone but still starts the classroom.
 */
export function startTelemetry({ uploads = true }: { uploads?: boolean } = {}): () => void {
  if (mounted++)
    return () => {
      mounted--;
    };
  let backgroundAt = 0;
  let stopTala: (() => void) | undefined;
  const flush = () => {
    if (uploads && enabled && AppState.currentState === 'active')
      void assessmentReports.flush().then(() => queue.flush());
  };
  // Initialization records first_open and this process's session atomically.
  void getRepository()
    .then(async (repo) => {
      enabled = await repo.isEnabled();
      stopTala = await initTala({
        store: repo,
        installationId: repo.installationId,
        enabled,
      });
      // Routed by profile: it reaches a teacher only if this student joined a class.
      if (enabled && sessionEvent) teacherTrack([sessionEvent]);
      flush();
    })
    .catch(() => {});
  const timer = setInterval(flush, 30000);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      if (backgroundAt && Date.now() - backgroundAt >= 30 * 60000) {
        sessionId = newId();
        sessionEvent = event('session_started');
        if (enabled) {
          queue.enqueue([sessionEvent]);
          teacherTrack([sessionEvent]);
        }
      }
      backgroundAt = 0;
      flush();
    } else if (!backgroundAt) {
      backgroundAt = Date.now();
      activeRequest?.abort();
    }
  });
  return () => {
    mounted--;
    clearInterval(timer);
    sub.remove();
    stopTala?.();
    activeRequest?.abort();
  };
}

/** Disabling clears unsent data and stops future collection, including after restart. */
export async function telemetryEnabled(): Promise<boolean> {
  return (await getRepository()).isEnabled();
}
export async function setTelemetryEnabled(value: boolean): Promise<void> {
  enabled = false;
  activeRequest?.abort();
  await queue.drainWrites();
  const repo = await getRepository();
  await repo.setEnabled(value);
  enabled = value;
  await setTalaEnabled(value);
  if (value) {
    sessionId = newId();
    track('session_started');
    void queue.flush();
  }
}

/** Settings reads durable counters after all pending event writes have completed. */
export async function activitySummary() {
  await queue.drainWrites();
  return (await getRepository()).activity(Date.now(), profileSnapshot().activeId);
}

/** Record only chosen grade/language; never infer identity from a shared device. */
export function setTelemetryPersona(language: string | null, grade: number): void {
  const next: Props = { grade, ...(language ? { language } : {}) };
  if (persona.grade === next.grade && persona.language === next.language) return;
  persona = next;
  track('profile_updated');
}

export async function detailedActivity(
  start: number,
  end: number,
  profileId = profileSnapshot().activeId
) {
  await queue.drainWrites();
  return (await getRepository()).activityReport(start, end, profileId);
}
export function telemetryPersona(): Props {
  return { ...profileTelemetry(), ...persona };
}

/** Awaited before a profile-switch reload, so no write lands under the next student. */
export async function drainTelemetryWrites() {
  await assessmentReports.flush();
  await queue.drainWrites();
  await drainTeacherWrites();
}
