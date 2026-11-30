import { openOfflineMaterials, lockOfflineMaterials } from '../modules/tala-offline/src';
import { offlineEn } from '../../tala-web/src/i18n/parts/offline.en';
import { offlineFil } from '../../tala-web/src/i18n/parts/offline.fil';
import { OnDeviceScreen } from './features/local-ai/OnDeviceScreen';
import { localAiBuild } from './features/local-ai/runtime';
import { AboutScreen } from './features/AboutScreen';
import { markReady } from './runtime/diagnostics';
import React, { useEffect, useState, useRef, useMemo } from 'react';
import {
  View,
  Image,
  Text,
  FlatList,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  AppState,
  Alert,
  Share,
  Switch,
  BackHandler,
  StatusBar,
  useWindowDimensions,
} from 'react-native';
import { useFonts } from 'expo-font';
import * as SecureStore from 'expo-secure-store';
import * as Network from 'expo-network';
import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import {
  PlanSection,
  Plan,
  ClassRecord,
  GradeLevel,
  SessionMark,
  CalendarDay,
  DEFAULT_PACING_PARAMS,
  BUILTIN_TEMPLATES,
} from '@hiraia/tala-core/contracts';
import type {
  LocalRecord,
  SyncStatus,
  TimelineEntry,
  Template,
  TimelineInput,
  CalendarPreset,
  CurriculumPack,
  RealignmentPreview,
  Plan as PlanData,
  PlanSection as SectionData,
} from '@hiraia/tala-core/contracts';
import { engine as pacing } from '@hiraia/tala-core/pacing';
import { sizes, colors } from '@hiraia/tala-core/tokens';
import { createRuntime, resetRuntime, type Runtime } from './runtime/runtime';
import { initialConditions, transition, type Conditions } from './runtime/ladder';
import { createScheduler } from './runtime/scheduler';
import { registerBackground } from './runtime/background';
import { lockPlan, validatePlanForLock } from '@hiraia/tala-core/plan';
import { messageForError } from './runtime/errors';
import { markSession } from './runtime/session';
import { previewNoClass, hasIncompatibleMoves } from './runtime/realignment';
import { samplePack } from './runtime/sample';
import { sectionHistory } from './runtime/history';
import { referenceCache } from './runtime/reference';
import { today, newId, timelineInput, setupClass, createPlan, samplePreset } from './runtime/model';
import { exportWithFallback, printPageSize, type PrintInput } from './runtime/print';
import {
  ActionRow,
  Body,
  Brand,
  Button,
  Disclosure,
  Field,
  Icon,
  Meta,
  Notice,
  PageTitle,
  Title,
  styles,
} from './ui/components';
import { Navigation, PortalHeader, portalCopy, type Destination } from './ui/PortalChrome';
import { LibraryHome, WeekOpening, displayDate } from './ui/PortalPages';
import { topicTitle } from '../../tala-web/src/data/topics';
import { termWeekFor } from '../../tala-web/src/data/recommend';
import { addDays, mondayOf } from '../../tala-web/src/data/ids';
import { ContentEditor } from './ui/ContentEditor';
import { en, type StringKey } from './i18n/en';
import { fil } from './i18n/fil';
import { GenerationScreen } from './features/GenerationScreen';
import { RosterScreen } from './features/RosterScreen';
import { CommunityScreen, PostScreen } from './features/CommunityScreen';
import { staged } from './features/atomic';
import { applyPreviews } from './features/realignment';
type Tab = Destination;
type Page =
  | 'main'
  | 'setup'
  | 'settings'
  | 'about'
  | 'local-ai'
  | 'lesson'
  | 'conflict'
  | 'preview'
  | 'auth'
  | 'generation'
  | 'roster'
  | 'post'
  | 'create-choice';
export default function App() {
  const [fontLoaded] = useFonts({ FrauncesSemiBold: require('../assets/Fraunces-SemiBold.ttf') });
  const [bootAttempt, setBootAttempt] = useState(0);
  const [rt, setRt] = useState<Runtime | null>(null),
    [bootError, setBootError] = useState(false),
    [language, setLanguage] = useState<'fil' | 'en'>('fil');
  const t = (k: StringKey) => (language === 'fil' ? fil : en)[k];
  const [tab, setTab] = useState<Tab>('week'),
    [page, setPage] = useState<Page>('main');
  const labels = portalCopy[language];
  const window = useWindowDimensions();
  const [viewport, setViewport] = useState<{ width: number; height: number } | null>(null);
  const { width, height } = viewport ?? window;
  const rail = width >= sizes.wideBreakpoint && height >= 430;
  const [showSync, setShowSync] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [classChoice, setClassChoice] = useState<string | null>(null);
  const [conditions, setConditions] = useState<Conditions>(initialConditions);
  const conditionRef = useRef(conditions);
  conditionRef.current = conditions;
  const ladder = transition(conditions, {});
  const [status, setStatus] = useState<SyncStatus | null>(null),
    [message, setMessage] = useState<StringKey | null>(null),
    [busy, setBusy] = useState(false);
  const [plans, setPlans] = useState<LocalRecord<'plan'>[]>([]),
    [classes, setClasses] = useState<LocalRecord<'class'>[]>([]),
    [sections, setSections] = useState<LocalRecord<'plan_section'>[]>([]),
    [input, setInput] = useState<TimelineInput | null>(null),
    [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [selected, setSelected] = useState<PlanData | null>(null),
    [editing, setEditing] = useState(false),
    [presets, setPresets] = useState<CalendarPreset[]>([]),
    [packs, setPacks] = useState<CurriculumPack[]>([]),
    [presetId, setPresetId] = useState('');
  const [className, setClassName] = useState(''),
    [school, setSchool] = useState(''),
    [subject, setSubject] = useState('Science'),
    [grades, setGrades] = useState('3'),
    [starts, setStarts] = useState<Record<string, string>>({});
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [name, setName] = useState(''),
    [register, setRegister] = useState(false),
    [authenticated, setAuthenticated] = useState(false);
  const [customTemplate, setCustomTemplate] = useState<Template | null>(null);
  const [featurePending, setFeaturePending] = useState(0);
  const [pendingSlot, setPendingSlot] = useState<TimelineEntry | null>(null);
  const [featureClass, setFeatureClass] = useState<string | null>(null);
  const [communityQuery, setCommunityQuery] = useState<
    React.ComponentProps<typeof CommunityScreen>['initialQuery']
  >({});
  const [olderId, setOlderId] = useState('');
  const featureRuntime = useRef<Runtime | null>(null);
  const [templateChoice, setTemplateChoice] = useState('');
  const [paper, setPaper] = useState<'a4' | 'long'>('a4'),
    [previews, setPreviews] = useState<RealignmentPreview[]>([]),
    [pendingDay, setPendingDay] = useState<ReturnType<typeof CalendarDay.parse> | null>(null),
    [undo, setUndo] = useState<(() => Promise<void>) | null>(null),
    [bytes, setBytes] = useState(0);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const drafts = useRef<Record<string, SectionData>>({});
  const history = useRef<ReturnType<typeof sectionHistory> | null>(null);
  const queue = useRef(Promise.resolve()),
    cancel = useRef(false),
    scheduler = useRef<ReturnType<typeof createScheduler> | null>(null),
    inputRef = useRef(input);
  inputRef.current = input;
  async function refresh(runtime = rt) {
    if (!runtime) return;
    const [p, c, s, st] = await Promise.all([
      runtime.engine.list('plan'),
      runtime.engine.list('class'),
      runtime.engine.list('plan_section'),
      runtime.engine.status(),
    ]);
    setPlans(p.filter((p) => p.data.state !== 'archived'));
    setClasses(c.filter((c) => !c.data.archived));
    setSections(
      s.map((row) => (drafts.current[row.id] ? { ...row, data: drafts.current[row.id]! } : row))
    );
    setSelected((current) => {
      if (!current) return null;
      const remote = p.find((row) => row.id === current.id)?.data;
      return remote?.state === 'locked' && current.state !== 'locked' ? remote : current;
    });
    setStatus(st);
    const cache = referenceCache(runtime.store, runtime.client);
    const [pk, pr] = await Promise.all([cache.packs(), cache.presets()]);
    setPacks(pk);
    setPresets(pr);
    const d = new Date();
    d.setDate(d.getDate() + 31);
    const i = await timelineInput(runtime.engine, pk, today(), d.toISOString().slice(0, 10));
    setInput(i);
    setEntries(i ? pacing.buildTimeline(i) : []);
    const profile = await runtime.engine.get('profile', 'profile');
    if (profile) {
      setLanguage(profile.data.uiLanguage);
      setConditions((old) => ({ ...old, dataSaver: profile.data.dataSaver }));
    } else {
      const savedLanguage = await runtime.store.getMeta('language');
      if (savedLanguage === 'en' || savedLanguage === 'fil') setLanguage(savedLanguage);
    }
    setBytes(Number((await runtime.store.getMeta('network.bytes')) ?? 0));
  }
  function error(cause?: unknown) {
    setMessage(messageForError(cause));
    setConditions((old) => ({ ...old, storageFull: Paths.availableDiskSpace < 1024 * 1024 }));
  }
  // Saves are serialised, including rapid keystrokes; no out-of-order write can replace a newer edit.
  function save(action: () => Promise<unknown>) {
    if (!ladder.canWrite) return;
    setMessage('saving');
    queue.current = queue.current
      .then(async () => {
        if (!transition(conditionRef.current, {}).canWrite) return;
        await action();
        setMessage('saved');
        scheduler.current?.kick();
      })
      .catch(error);
  }
  async function act(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (cause) {
      error(cause);
    }
  }
  useEffect(() => {
    let alive = true;
    let unsubscribe = () => {},
      unsubscribeTasks = () => {};
    void createRuntime()
      .then(async (runtime) => {
        if (!alive) return;
        setRt(runtime);
        featureRuntime.current = runtime;
        await runtime.features.start();
        const refreshTasks = async () => {
          const all = await runtime.features.tasks.list();
          if (alive)
            setFeaturePending(
              all.filter((t) => ['queued', 'polling', 'sending'].includes(t.state)).length
            );
        };
        await refreshTasks();
        unsubscribeTasks = runtime.features.tasks.subscribe(() => void refreshTasks());
        history.current = sectionHistory(runtime.engine, newId, () => new Date());
        await refresh(runtime);
        setConditions((c) => ({
          ...c,
          dataSaver: c.dataSaver,
          lowStorage: Paths.availableDiskSpace < 50_000_000,
          storageFull: Paths.availableDiskSpace < 1_000_000,
        }));
        const saver = await runtime.store.getMeta('dataSaver');
        if (saver === 'true') setConditions((c) => ({ ...c, dataSaver: true }));
        setName((await runtime.store.getMeta('teacherName')) ?? '');
        const token = await SecureStore.getItemAsync('tala.session');
        setAuthenticated(!!token);
        if (!token && (await runtime.engine.list('class')).length === 0) setPage('auth');
        const expires = await SecureStore.getItemAsync('tala.offline-until');
        if (expires && new Date(expires).getTime() < Date.now())
          setConditions((c) => ({ ...c, sessionExpired: true }));
        unsubscribe = runtime.engine.subscribe((changed) => {
          if (
            editingRef.current &&
            changed.every((c) => c.entity === 'plan_section' || c.entity === 'section_revision')
          ) {
            void runtime.engine.status().then(setStatus);
            return;
          }
          void refresh(runtime).catch(error);
        });
        scheduler.current = createScheduler(runtime.engine, {
          online: () => conditionRef.current.connected && !conditionRef.current.sessionExpired,
          light: () => transition(conditionRef.current, {}).rung !== 'full',
          changed: (ok, ms, report) => {
            if (report.lockCopies.length) setMessage('lockedCopy');
            else if (report.rejected) setMessage('sendRejected');
            else if (report.error === 'unauthenticated') setMessage('signInAgain');
            setConditions((c) => ({ ...c, serverDown: !ok, slow: ok ? ms > 4000 : c.slow }));
            void runtime.features.tick(
              conditionRef.current.connected &&
                !conditionRef.current.sessionExpired &&
                transition(conditionRef.current, {}).canWrite
            );
            void refresh(runtime);
          },
        });
        scheduler.current.kick();
        await registerBackground(async () => {
          if (!(await SecureStore.getItemAsync('tala.session'))) return true;
          await runtime.features.tick(true);
          const result = await runtime.engine.sync();
          return result.ok;
        });
      })
      .catch(() => setBootError(true));
    return () => {
      alive = false;
      unsubscribe();
      unsubscribeTasks();
      scheduler.current?.stop();
      featureRuntime.current?.features.stop();
    };
  }, [bootAttempt]);
  useEffect(() => {
    const net = Network.addNetworkStateListener((n) => {
      setConditions((c) => ({
        ...c,
        connected: !!n.isConnected && n.isInternetReachable !== false,
        metered: n.type === Network.NetworkStateType.CELLULAR,
      }));
      if (n.isConnected) setTimeout(() => scheduler.current?.kick(), 0);
    });
    void Network.getNetworkStateAsync().then((n) =>
      setConditions((c) => ({
        ...c,
        connected: !!n.isConnected && n.isInternetReachable !== false,
        metered: n.type === Network.NetworkStateType.CELLULAR,
      }))
    );
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setConditions((c) => ({
          ...c,
          lowStorage: Paths.availableDiskSpace < 50_000_000,
          storageFull: Paths.availableDiskSpace < 1_000_000,
        }));
        scheduler.current?.kick();
      } else void queue.current;
    });
    const memory = AppState.addEventListener('memoryWarning', () =>
      setConditions((c) => ({ ...c, lowMemory: true }))
    );
    return () => {
      net.remove();
      app.remove();
      memory.remove();
    };
  }, []);
  useEffect(() => {
    if (!rt || !authenticated || !conditions.connected || conditions.lowStorage) return;
    const cache = referenceCache(rt.store, rt.client);
    void cache
      .refresh(
        [
          ...classes.flatMap((c) => c.data.gradeGroups.map((g) => g.grade)),
          ...grades.split(',').map((g) => g.trim()),
        ],
        ['science']
      )
      .then(() => refresh(rt))
      .catch(() => {});
  }, [rt, authenticated, classes.length, conditions.connected, grades]);
  useEffect(() => {
    if (rt)
      void rt.features
        .tick(
          conditions.connected &&
            !conditions.serverDown &&
            !conditions.sessionExpired &&
            ladder.canWrite
        )
        .catch(error);
  }, [rt, conditions.connected, conditions.serverDown, conditions.sessionExpired, ladder.canWrite]);
  useEffect(() => {
    if (rt && selected) {
      const template = BUILTIN_TEMPLATES.find((t) => t.id === selected.templateId);
      if (template) setCustomTemplate(template);
      else
        void rt.engine
          .get('template', selected.templateId)
          .then((row) => setCustomTemplate(row?.data ?? null));
    }
  }, [rt, selected?.templateId]);
  useEffect(() => {
    if (rt && fontLoaded) markReady();
  }, [rt, fontLoaded]);
  function goBack() {
    if (showSync) {
      setShowSync(false);
      return true;
    }
    if (page === 'main' && tab === 'community') {
      setTab('library');
      return true;
    }
    if (page === 'main' && tab !== 'week') {
      setTab('week');
      return true;
    }
    if (page === 'main' || (page === 'auth' && !authenticated && !classes.length)) return false;
    const destination: Page =
      page === 'about' || page === 'local-ai'
        ? 'settings'
        : (page === 'post' || page === 'conflict' || page === 'generation') && selected
          ? 'lesson'
          : 'main';
    void queue.current.then(() => setPage(destination));
    return true;
  }
  useEffect(() => {
    const handle = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => handle.remove();
  }, [page, tab, showSync, authenticated, classes.length, selected]);
  const rangeStart = addDays(mondayOf(today()), weekOffset * 7),
    rangeEnd = addDays(rangeStart, 6);
  const slotTimes = useMemo(
    () =>
      new Map(
        (input?.assignments ?? []).flatMap((a) =>
          a.slots.map((slot) => [a.id + '/' + slot.id, slot.startTime] as const)
        )
      ),
    [input]
  );
  const weekEntries = useMemo(() => {
    if (!input) return [];
    const timeline =
      rangeStart >= input.from && rangeEnd <= input.to
        ? entries
        : pacing.buildTimeline({ ...input, from: rangeStart, to: rangeEnd });
    const startTime = (e: TimelineEntry) =>
      slotTimes.get(e.assignmentId + '/' + e.slotId) ?? '99:99';
    return timeline
      .filter((e) => e.date >= rangeStart && e.date <= rangeEnd)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          startTime(a).localeCompare(startTime(b)) ||
          a.subjectName.localeCompare(b.subjectName)
      );
  }, [input, entries, slotTimes, rangeStart, rangeEnd]);
  const heroDate = weekEntries.find(
    (e) => (weekOffset !== 0 || e.date >= today()) && e.kind !== 'before_tala'
  )?.date;
  if (!rt)
    return (
      <View style={styles.screen}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.pad}>
          <Brand />
          <Body>{t(bootError ? 'encryptedBuild' : 'loading')}</Body>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.placeholder} />
          ))}
          {bootError && (
            <Button
              label={t('retry')}
              onPress={() => {
                setBootError(false);
                setBootAttempt((n) => n + 1);
              }}
            />
          )}
        </View>
      </View>
    );
  const currentSections = sections.filter((s) => s.data.planId === selected?.id),
    conflict = currentSections.find((s) => s.conflict);
  function goLesson(plan: PlanData) {
    history.current?.reset();
    drafts.current = {};
    setSelected(plan);
    setEditing(false);
    setPage('lesson');
  }
  async function write(date = today(), assignmentId: string | null = null, classId?: string) {
    if (!transition(conditionRef.current, {}).canWrite) return;
    const cls = (classes.find((c) => c.id === classId) ?? classes[0])?.data;
    if (!cls) {
      setPage('setup');
      return;
    }
    const entry = [...weekEntries, ...entries].find(
      (e) => e.date === date && e.assignmentId === assignmentId && e.classId === cls.id
    );
    const assignment = input?.assignments.find((a) => a.id === assignmentId);
    const curriculumVersion =
      input?.tracks.find((track) => track.assignmentId === assignmentId)?.curriculumVersion ?? null;
    const plan = await createPlan(
      rt!.engine,
      cls,
      date,
      assignmentId,
      templateChoice,
      entry
        ? {
            competencies: entry.byGroup,
            subjectName: entry.subjectName,
            learningAreaId: assignment?.learningAreaId ?? null,
            curriculumVersion,
          }
        : {}
    );
    goLesson(plan);
    setEditing(true);
    return plan;
  }
  async function login() {
    setBusy(true);
    cancel.current = false;
    const ctrl = new AbortController();
    abort.current = () => ctrl.abort();
    try {
      const result = register
        ? await rt!.client.call('auth.register', {
            body: {
              email,
              password,
              displayName: name,
              uiLanguage: language,
              deviceLabel: 'Tala Android',
            },
            signal: ctrl.signal,
          })
        : await rt!.client.call('auth.login', {
            body: { email, password, deviceLabel: 'Tala Android' },
            signal: ctrl.signal,
          });
      const owner = await rt!.store.getMeta('owner');
      if (owner && owner !== result.user.id) throw new Error('Different account');
      await rt!.store.commit({ meta: { owner: result.user.id } });
      lockOfflineMaterials();
      await SecureStore.setItemAsync('tala.session', result.token);
      const until = new Date(
        Math.max(new Date(result.expiresAt).getTime(), Date.now() + 30 * 86400000)
      ).toISOString();
      await SecureStore.setItemAsync('tala.offline-until', until);
      const localProfile = await rt!.engine.get('profile', 'profile');
      if (localProfile)
        await rt!.engine.put('profile', {
          ...localProfile.data,
          displayName: result.user.displayName,
        });
      setAuthenticated(true);
      setName(result.user.displayName);
      await rt!.store.commit({ meta: { teacherName: result.user.displayName } });
      setPassword('');
      setConditions((c) => ({ ...c, sessionExpired: false }));
      setPage(classes.length ? 'main' : 'setup');
      setTimeout(() => scheduler.current?.start(), 0);
    } catch (cause) {
      setMessage(messageForError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function setup(sample: boolean) {
    if (!rt || !transition(conditionRef.current, {}).canWrite) return;
    const parsed = (sample ? ['3', '4'] : grades.split(',')).map((g) => GradeLevel.parse(g.trim()));
    const preset = sample ? samplePreset() : (presets.find((p) => p.id === presetId) ?? presets[0]);
    if (!preset) {
      setMessage('noPreset');
      return;
    }
    let setupPacks = packs.filter((p) => p.curriculumVersion !== 'sample');
    if (sample) {
      const added = parsed.map((g) => samplePack(g, language));
      const ids = new Set<string>(JSON.parse((await rt.store.getMeta('packs')) ?? '[]'));
      const meta: Record<string, string> = {};
      for (const p of added) {
        ids.add(p.packId);
        meta[`pack.${p.packId}`] = JSON.stringify(p);
      }
      meta.packs = JSON.stringify([...ids]);
      await rt.store.commit({ meta });
      setupPacks = added;
    }
    await staged(rt.engine, async (engine) => {
      const cls = await setupClass(engine, {
        name: sample ? t('sampleLabel') : className || t('class'),
        teacherName: name || t('sampleLabel'),
        uiLanguage: language,
        school,
        subject,
        grades: parsed,
        preset,
        sample,
        packs: setupPacks,
        starts,
      });
      if (sample) {
        for (let offset = 0; offset < 3; offset++) {
          const d = new Date();
          d.setDate(d.getDate() + offset);
          const plan = await createPlan(engine, cls, d.toISOString().slice(0, 10));
          await engine.put('plan', {
            ...plan,
            title: `${t('sampleLesson')} ${offset + 1}`,
            subjectName: subject,
            competencies: Object.fromEntries(
              cls.gradeGroups.map((g) => [
                g.id,
                [setupPacks.find((p) => p.grade === g.grade)!.competencies[offset]!.id],
              ])
            ),
          });
          for (const row of (await engine.list('plan_section')).filter(
            (s) => s.data.planId === plan.id
          )) {
            const rich = [{ t: 'p' as const, spans: [{ text: t('samplePrompt') }] }];
            const old = row.data.content;
            const content =
              old.type === 'list'
                ? { ...old, items: [t('sampleObjective')] }
                : old.type === 'text'
                  ? { ...old, blocks: rich }
                  : old.type === 'pergroup'
                    ? {
                        ...old,
                        groups: Object.fromEntries(Object.keys(old.groups).map((id) => [id, rich])),
                      }
                    : old.type === 'procedure'
                      ? { ...old, steps: old.steps.map((step) => ({ ...step, body: rich })) }
                      : old.type === 'multigrade'
                        ? {
                            ...old,
                            blocks: old.blocks.map((block) => ({
                              ...block,
                              groups: Object.fromEntries(
                                Object.entries(block.groups).map(([id, g]) => [
                                  id,
                                  { ...g, activity: rich },
                                ])
                              ),
                            })),
                          }
                        : old;
            await engine.put('plan_section', { ...row.data, content });
          }
        }
        await engine.put('student', {
          id: newId(),
          classId: cls.id,
          gradeGroupId: cls.gradeGroups[0]!.id,
          displayName: 'Sample Learner',
          familyName: '',
          givenName: '',
          middleName: '',
          suffix: '',
          sex: null,
          localId: null,
          order: 0,
          importId: null,
        });
      }
    });
    await refresh();
    setPage('main');
  }
  async function lock() {
    if (!selected || !transition(conditionRef.current, {}).canWrite) return;
    await queue.current;
    const template =
      BUILTIN_TEMPLATES.find((t) => t.id === selected.templateId) ??
      (await rt!.engine.get('template', selected.templateId))?.data;
    if (!template) throw Error('Template missing');
    const cls = classes.find((c) => selected.placements.some((p) => p.classId === c.id))?.data;
    const allSections = (await rt!.engine.list('plan_section'))
      .filter((s) => s.data.planId === selected.id)
      .map((s) => s.data);
    if (
      selected.state !== 'locked' &&
      !validatePlanForLock(selected, allSections, template, cls).ok
    ) {
      setMessage('completeRequired');
      return;
    }
    const next =
      selected.state === 'locked'
        ? Plan.parse({ ...selected, state: 'draft', lock: null, submitted: null })
        : lockPlan({
            plan: selected,
            sections: allSections,
            template,
            class: cls,
            teacherName: name,
            at: new Date().toISOString(),
            revision: null,
          });
    await queue.current;
    if (next.lock)
      next.lock.sectionRevs = Object.fromEntries(
        (await rt!.engine.list('plan_section'))
          .filter((s) => s.data.planId === selected.id)
          .map((s) => [s.id, s.rev])
      );
    await rt!.engine.put('plan', next);
    setSelected(next);
    setEditing(false);
  }
  async function pdf(server = false) {
    if (!selected) return;
    setBusy(true);
    setMessage('pdfWait');
    cancel.current = false;
    await queue.current;
    const printPlan = (await rt!.engine.get('plan', selected.id))?.data ?? selected;
    const customTemplate = await rt!.engine.get('template', printPlan.templateId);
    const printOptions: PrintInput = {
      plan: printPlan,
      sections: (await rt!.engine.list('plan_section'))
        .filter((s) => s.data.planId === printPlan.id)
        .map((s) => s.data),
      template:
        BUILTIN_TEMPLATES.find((t) => t.id === printPlan.templateId) ??
        customTemplate?.data ??
        BUILTIN_TEMPLATES[0]!,
      class: classes.find((c) => printPlan.placements.some((p) => p.classId === c.id))?.data,
      schoolYear: input?.schoolYear,
      teacherName: name,
      lang: language,
      paper,
      includeImages: ladder.downloadAttachments,
      competencyLookup: (id) => input?.competencies.find((c) => c.id === id),
    };
    const [width, height] = printPageSize(printOptions);
    const shareFile = async (uri: string) => {
      if (cancel.current) return;
      if (await Sharing.isAvailableAsync())
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf' });
      else await Print.printAsync({ uri });
    };
    const serverCopy = async () => {
      const data = await rt!.client.call('print.planPdf', {
        params: { planId: selected.id },
        query: { paper, images: false },
      });
      const file = new File(Paths.cache, `tala-${selected.id}.pdf`);
      file.write(new Uint8Array(data));
      await shareFile(file.uri);
    };
    try {
      if (server) await serverCopy();
      else {
        const result = await exportWithFallback(
          printOptions,
          {
            print: async (html) => {
              const result = await Print.printToFileAsync({
                html,
                width,
                height,
              });
              await shareFile(result.uri);
            },
            text: async (text) => {
              if (!cancel.current) await Share.share({ message: text });
            },
            server: conditions.connected ? serverCopy : undefined,
          },
          () => cancel.current
        );
        if (result === 'text') setMessage('textFallback');
      }
    } catch {
      setMessage('textFallback');
    } finally {
      setBusy(false);
    }
  }
  async function noClass() {
    if (!input) return;
    const day = CalendarDay.parse({
      id: newId(),
      schoolYearId: input.schoolYear.id,
      date: today(),
      kind: 'suspension',
      label: t('noClass'),
    });
    setPendingDay(day);
    setPreviews(previewNoClass(input, day));
    setPage('preview');
  }
  function changeLanguage() {
    const next = language === 'en' ? 'fil' : 'en';
    setLanguage(next);
    save(async () => {
      const profile = await rt!.engine.get('profile', 'profile');
      if (profile) await rt!.engine.put('profile', { ...profile.data, uiLanguage: next });
      else await rt!.store.commit({ meta: { language: next } });
    });
  }
  function openMaterials() {
    void act(async () => {
      try {
        await openOfflineMaterials(await SecureStore.getItemAsync('tala.session'), language);
      } catch (error) {
        const copy = language === 'fil' ? offlineFil : offlineEn,
          code = (error as { code?: string })?.code;
        Alert.alert(
          copy['offline.title'],
          copy[
            code === 'access_denied'
              ? 'offline.accountLocked'
              : code === 'storage_full'
                ? 'offline.storageFull'
                : code === 'network_failed'
                  ? 'offline.networkFailed'
                  : 'offline.storageUnavailable'
          ]
        );
      }
    });
  }
  const navLabels = {
    week: t('week'),
    library: labels.library,
    lessons: t('lessons'),
    community: t('community'),
    class: t('class'),
  };
  const chooseTab = (key: Tab) => {
    setShowSync(false);
    setTab(key);
    setPage('main');
  };
  const selectedClass =
    classes.find((c) => c.id === classChoice) ??
    classes.find((c) => c.id === input?.classes[0]?.id) ??
    classes[0];
  const pending = (status?.pending ?? 0) + featurePending;
  const renderEntry = ({ item: e }: { item: TimelineEntry }) => {
    const cls = classes.find((c) => c.id === e.classId)?.data;
    const topics = [...new Set(Object.values(e.byGroup).flat())]
      .map((id) => input?.competencies.find((c) => c.id === id))
      .filter((c) => c !== undefined);
    const titles = [...new Set(topics.map(topicTitle))];
    const time = slotTimes.get(e.assignmentId + '/' + e.slotId);
    return e.kind === 'before_tala' ? (
      <View style={styles.card}>
        <Body>
          {e.date} · {e.subjectName}
        </Body>
        <Body>{t('before_tala')}</Body>
      </View>
    ) : (
      <View style={styles.card}>
        {cls?.isSample && <Meta>{t('sampleLabel')}</Meta>}
        <Meta>
          {[displayDate(e.date, language), time, e.minutes + ' min'].filter(Boolean).join(' · ')}
        </Meta>
        <Text style={styles.kicker}>{[e.subjectName, cls?.name].filter(Boolean).join(' · ')}</Text>
        <Title>{titles.length ? titles.join(' · ') : e.subjectName}</Title>
        <Meta>{e.mark ? t(e.mark) : t(e.planState === 'none' ? 'noPlan' : e.planState)}</Meta>
        {topics.length > 0 && (
          <Disclosure label={labels.competency}>
            {topics.map((c) => (
              <Body key={c.id}>{c.text}</Body>
            ))}
          </Disclosure>
        )}
        <Button
          label={t(e.planId ? 'view' : 'write')}
          onPress={() => {
            const p = plans.find((p) => p.id === e.planId);
            if (p) goLesson(p.data);
            else {
              setPendingSlot(e);
              setPage('create-choice');
            }
          }}
        />
        <Disclosure label={labels.marks}>
          {(['taught', 'partial', 'not_taught'] as const).map((mark) => (
            <Button
              key={mark}
              disabled={!ladder.canWrite}
              label={t(mark)}
              onPress={() =>
                save(async () => {
                  const undoMark = await markSession(rt!.engine, e, mark, newId);
                  setUndo(() => undoMark);
                })
              }
            />
          ))}
        </Disclosure>
      </View>
    );
  };
  return (
    <View
      style={styles.screen}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0)
          setViewport((old) =>
            old?.width === width && old?.height === height ? old : { width, height }
          );
      }}
    >
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <PortalHeader
          auth={page === 'auth'}
          back={page !== 'main' && (page !== 'auth' || classes.length > 0)}
          onBack={goBack}
          backLabel={t('back')}
          settings={t('settings')}
          onSettings={() => {
            setShowSync(false);
            setPage('settings');
          }}
          sync={labels.sync}
          online={conditions.connected && !conditions.serverDown}
          onSync={() => setShowSync((v) => !v)}
          language={language}
          onLanguage={changeLanguage}
        />
        {showSync && (
          <View style={{ padding: 10, backgroundColor: colors.white }}>
            <Meta>
              {pending} {t('waiting')} · {t('lastSync')}:{' '}
              {status?.lastSyncedAt
                ? new Date(status.lastSyncedAt).toLocaleString(
                    language === 'fil' ? 'fil-PH' : 'en-PH'
                  )
                : t('never')}{' '}
              · {status?.conflicts ?? 0} {t('conflicts')}
            </Meta>
          </View>
        )}
        {ladder.banner && (
          <View style={{ paddingHorizontal: 12, paddingTop: 5 }}>
            <Notice warning>
              {page === 'auth' && !authenticated && !classes.length && !conditions.connected
                ? labels.freshOffline
                : t(ladder.banner as StringKey)}
            </Notice>
          </View>
        )}
        {message &&
          (message !== 'signInAgain' || authenticated || classes.some((c) => !c.data.isSample)) && (
            <View style={{ paddingHorizontal: 12, paddingTop: 5 }}>
              <Notice>{t(message)}</Notice>
            </View>
          )}
        {busy && (
          <Button
            label={t('cancel')}
            onPress={() => {
              cancel.current = true;
              abort.current?.();
              setBusy(false);
            }}
          />
        )}
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {rail && page !== 'auth' && (
            <Navigation rail active={tab} labels={navLabels} onSelect={chooseTab} />
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            {page === 'main' && tab === 'week' && (
              <FlatList
                data={weekEntries}
                keyExtractor={(e) => `${e.date}.${e.assignmentId}.${e.slotId}`}
                renderItem={renderEntry}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={3}
                contentContainerStyle={styles.pad}
                ListHeaderComponent={
                  <View style={{ gap: 12, paddingBottom: 12 }}>
                    <WeekOpening
                      title={t('week')}
                      start={rangeStart}
                      end={rangeEnd}
                      language={language}
                      labels={labels}
                      onPrevious={() => setWeekOffset((w) => w - 1)}
                      onNext={() => setWeekOffset((w) => w + 1)}
                      heroDate={heroDate}
                      termWeek={termWeekFor(input?.schoolYear ?? null, rangeStart)}
                      sessions={
                        heroDate ? weekEntries.filter((e) => e.date === heroDate).length : 0
                      }
                    >
                      <Disclosure label={labels.actions}>
                        <Button
                          label={t('write')}
                          primary
                          icon="pencil"
                          disabled={!ladder.canWrite}
                          onPress={() => void act(() => write())}
                        />
                        <Button
                          label={t('noClass')}
                          icon="calendar"
                          disabled={!ladder.canWrite}
                          onPress={() => void act(noClass)}
                        />
                        <Button
                          label={labels.browse}
                          icon="book"
                          onPress={() => chooseTab('library')}
                        />
                        <Meta>
                          {t('month')} · {entries.length} {t('scheduled')}
                        </Meta>
                      </Disclosure>
                      <Disclosure label={t('attention')}>
                        {input?.tracks.map((track) => {
                          const term = input.schoolYear.terms.find((t) => t.id === track.termId),
                            assignment = input.assignments.find((a) => a.id === track.assignmentId);
                          if (!term || !assignment) return null;
                          const pace = pacing.computePacing({
                            track,
                            term,
                            assignment,
                            schoolYear: input.schoolYear,
                            calendarDays: input.calendarDays,
                            competencies: input.competencies.filter(
                              (c) => c.termIndex === term.index
                            ),
                            checks: input.checks,
                            marks: input.marks,
                            today: today(),
                            defaults: DEFAULT_PACING_PARAMS,
                          });
                          return (
                            <Body key={track.id}>
                              {assignment.subjectName}: {pace.sessionsBehind} {t('behind')} ·{' '}
                              {pace.atRisk.length} {t('attention')}
                            </Body>
                          );
                        })}
                      </Disclosure>
                    </WeekOpening>
                  </View>
                }
                ListEmptyComponent={
                  <>
                    <Body>{t('noTimeline')}</Body>
                    <Button label={t('setup')} onPress={() => setPage('setup')} />
                  </>
                }
              />
            )}
            {page === 'main' && tab === 'lessons' && (
              <FlatList
                data={plans}
                keyExtractor={(p) => p.id}
                initialNumToRender={20}
                maxToRenderPerBatch={20}
                windowSize={3}
                contentContainerStyle={styles.pad}
                ListHeaderComponent={
                  <View style={{ gap: 12, paddingBottom: 12 }}>
                    <PageTitle>{t('lessons')}</PageTitle>
                    <Button
                      label={
                        BUILTIN_TEMPLATES.find((t) => t.id === templateChoice)?.name[language] ??
                        t('templateDefault')
                      }
                      onPress={() => {
                        const ids = ['', 'tpl.dlp.v1', 'tpl.dll.v1', 'tpl.multigrade.v1'];
                        setTemplateChoice(ids[(ids.indexOf(templateChoice) + 1) % ids.length]!);
                      }}
                    />
                    <Button
                      primary
                      disabled={!ladder.canWrite}
                      label={t('write')}
                      onPress={() => void act(() => write())}
                    />
                    <Disclosure label={t('openOlderLesson')}>
                      <Field label={t('olderPlanId')} value={olderId} onChange={setOlderId} />
                      <Button
                        label={t('openOlderLesson')}
                        disabled={!conditions.connected || !olderId.trim()}
                        onPress={() =>
                          void act(async () => {
                            const result = await rt.engine.fetchPlans([olderId.trim()]);
                            if (!result.ok) throw Error('Fetch failed');
                            const row = await rt.engine.get('plan', olderId.trim());
                            if (row) goLesson(row.data);
                          })
                        }
                      />
                    </Disclosure>
                  </View>
                }
                ListEmptyComponent={
                  <View style={styles.card}>
                    <Image
                      accessible={false}
                      source={require('../assets/portal/empty.jpg')}
                      style={{ width: '100%', aspectRatio: 3 }}
                      resizeMode="cover"
                    />
                    <Body>{t('empty')}</Body>
                  </View>
                }
                renderItem={({ item: p }) => (
                  <View style={styles.card}>
                    <View style={styles.horizontal}>
                      <Icon name="lessons" color={colors.talaTeal} />
                      <Title>{p.data.title}</Title>
                    </View>
                    <Meta>{t(p.data.state === 'locked' ? 'locked' : 'draft')}</Meta>
                    <Button label={t('view')} onPress={() => goLesson(p.data)} />
                  </View>
                )}
              />
            )}
            {page === 'main' && tab === 'library' && (
              <LibraryHome
                wide={rail}
                labels={labels}
                community={t('community')}
                onOpen={openMaterials}
                onCommunity={() => chooseTab('community')}
              />
            )}
            {page === 'main' && tab === 'community' && (
              <CommunityScreen
                rt={rt}
                t={t}
                online={conditions.connected && !conditions.serverDown}
                canWrite={ladder.canWrite}
                language={language}
                onOpen={goLesson}
                onBack={() => setTab('library')}
                initialQuery={communityQuery}
              />
            )}
            {page === 'main' && tab === 'class' && (
              <FlatList
                data={selectedClass ? [selectedClass] : []}
                keyExtractor={(c) => c.id}
                contentContainerStyle={styles.pad}
                ListHeaderComponent={
                  <View style={{ gap: 12, paddingBottom: 12 }}>
                    <PageTitle>{selectedClass?.data.name ?? t('class')}</PageTitle>
                    <Button
                      label={labels.addClass}
                      icon="plus"
                      disabled={!ladder.canWrite}
                      onPress={() => setPage('setup')}
                    />
                    {classes.length > 1 && (
                      <Disclosure label={labels.otherClasses}>
                        {classes.map((c) => (
                          <ActionRow
                            key={c.id}
                            icon={c.id === selectedClass?.id ? 'checkCircle' : 'school'}
                            label={c.data.name}
                            onPress={() => setClassChoice(c.id)}
                          />
                        ))}
                      </Disclosure>
                    )}
                  </View>
                }
                renderItem={({ item: c }) => (
                  <View style={styles.card}>
                    <Title>{labels.groups}</Title>
                    {c.data.isSample && <Meta>{t('sampleLabel')}</Meta>}
                    {c.data.gradeGroups.map((g) => (
                      <View
                        key={g.id}
                        style={[
                          styles.horizontal,
                          styles.rule,
                          { minHeight: 48, paddingVertical: 6 },
                        ]}
                      >
                        <Icon name="users" color={colors.talaTeal} />
                        <Body>
                          {labels.grade} {g.grade}
                        </Body>
                      </View>
                    ))}
                    <Title>{labels.schedule}</Title>
                    {input?.assignments
                      .filter((a) => a.classId === c.id)
                      .map((a) => (
                        <View key={a.id} style={styles.rule}>
                          <Body>{a.subjectName}</Body>
                          <Meta>
                            {a.slots.length}{' '}
                            {language === 'fil' ? 'sesyon bawat linggo' : 'sessions per week'}
                          </Meta>
                        </View>
                      ))}
                    <Button
                      label={t('importRoster')}
                      onPress={() => {
                        setFeatureClass(c.id);
                        setPage('roster');
                      }}
                    />
                    <Meta>{t('activity')}</Meta>
                    <ActionRow
                      label={t('settings')}
                      icon="settings"
                      onPress={() => setPage('settings')}
                    />
                    {c.data.isSample && (
                      <Button
                        disabled={!ladder.canWrite}
                        label={t('removeSample')}
                        onPress={() =>
                          save(async () => {
                            const samplePlans = (await rt.engine.list('plan')).filter(
                              (p) =>
                                p.data.placements.length &&
                                p.data.placements.every((pl) => pl.classId === c.id)
                            );
                            await rt.engine.batch([
                              { op: 'put', entity: 'class', data: { ...c.data, archived: true } },
                              ...samplePlans.map((p) => ({
                                op: 'put' as const,
                                entity: 'plan' as const,
                                data: { ...p.data, state: 'archived' },
                              })),
                            ]);

                            setUndo(() => async () => {
                              await rt.engine.batch([
                                { op: 'put', entity: 'class', data: c.data },
                                ...samplePlans.map((p) => ({
                                  op: 'put' as const,
                                  entity: 'plan' as const,
                                  data: p.data,
                                })),
                              ]);
                            });
                          })
                        }
                      />
                    )}
                  </View>
                )}
              />
            )}
            {page === 'generation' && selected && (
              <GenerationScreen
                rt={rt}
                t={t}
                online={conditions.connected && !conditions.serverDown}
                canWrite={ladder.canWrite}
                language={language}
                onOpen={goLesson}
                onBack={() => setPage('main')}
                plan={selected}
              />
            )}
            {page === 'roster' && featureClass && (
              <RosterScreen
                rt={rt}
                t={t}
                online={conditions.connected && !conditions.serverDown}
                canWrite={ladder.canWrite}
                language={language}
                onOpen={goLesson}
                onBack={() => setPage('main')}
                classId={featureClass}
              />
            )}
            {page === 'post' && selected && (
              <PostScreen
                rt={rt}
                t={t}
                online={conditions.connected && !conditions.serverDown}
                canWrite={ladder.canWrite}
                language={language}
                onOpen={goLesson}
                onBack={() => setPage('lesson')}
                plan={selected}
              />
            )}
            {page === 'create-choice' && pendingSlot && (
              <ScrollView contentContainerStyle={styles.pad}>
                <PageTitle>{t('chooseLessonAction')}</PageTitle>
                <Body>
                  {pendingSlot.date} · {pendingSlot.subjectName}
                </Body>
                <Button
                  primary
                  label={t('write')}
                  disabled={!ladder.canWrite}
                  onPress={() =>
                    void act(() =>
                      write(pendingSlot.date, pendingSlot.assignmentId, pendingSlot.classId)
                    )
                  }
                />
                <Button
                  label={t('generateLesson')}
                  disabled={!ladder.canWrite}
                  onPress={() =>
                    void act(async () => {
                      const plan = await write(
                        pendingSlot.date,
                        pendingSlot.assignmentId,
                        pendingSlot.classId
                      );
                      if (plan) {
                        setSelected(plan);
                        setEditing(false);
                        setPage('generation');
                      }
                    })
                  }
                />
                <Button
                  label={t('findCommunity')}
                  onPress={() => {
                    const cls = classes.find((c) => c.id === pendingSlot.classId)?.data;
                    const assignment = input?.assignments.find(
                      (a) => a.id === pendingSlot.assignmentId
                    );
                    setCommunityQuery({
                      competencyId: Object.values(pendingSlot.byGroup).flat()[0],
                      grade: cls?.gradeGroups[0]?.grade,
                      language: assignment?.language ?? language,
                      multigrade:
                        cls && cls.gradeGroups.length > 1
                          ? cls.gradeGroups
                              .map((g) => g.grade)
                              .sort((a, b) => Number(a) - Number(b))
                              .join(',')
                          : undefined,
                    });
                    setTab('community');
                    setPage('main');
                  }}
                />
              </ScrollView>
            )}
            {page === 'auth' && (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pad}>
                <View
                  style={[
                    styles.card,
                    { width: '100%', maxWidth: 440, alignSelf: 'center', gap: 16, padding: 22 },
                  ]}
                >
                  <PageTitle>{t(register ? 'register' : 'signIn')}</PageTitle>
                  {register && <Field label={t('name')} value={name} onChange={setName} />}
                  <Field label={t('email')} value={email} onChange={setEmail} inputMode="email" />
                  <Field label={t('password')} value={password} onChange={setPassword} secure />
                  <Button
                    primary
                    disabled={busy}
                    label={t(register ? 'register' : 'signIn')}
                    onPress={() => void login()}
                  />
                  <Button
                    label={t(register ? 'signIn' : 'register')}
                    onPress={() => setRegister(!register)}
                  />
                  <Button label={t('sample')} onPress={() => void act(() => setup(true))} />
                  {classes.length > 0 && (
                    <Button label={t('offlineRead')} onPress={() => setPage('main')} />
                  )}
                </View>
              </ScrollView>
            )}
            {page === 'setup' && (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pad}>
                <PageTitle>{t('setup')}</PageTitle>
                <View style={styles.card}>
                  <Body>{t('setupNote')}</Body>
                  <Field label={t('schoolName')} value={school} onChange={setSchool} />
                  <Field label={t('className')} value={className} onChange={setClassName} />
                  <Field label={t('grade')} value={grades} onChange={setGrades} />
                  <Field label={t('subject')} value={subject} onChange={setSubject} />
                </View>
                <View style={styles.card}>
                  <Title>{t('schoolYear')}</Title>
                  {presets.map((p) => (
                    <Button
                      key={p.id}
                      label={`${p.id === presetId ? '✓ ' : ''}${p.label}${p.provisional ? ' · ' + t('estimated') : ''}`}
                      onPress={() => setPresetId(p.id)}
                    />
                  ))}
                  <Body>{t('estimated')}</Body>
                  {grades.split(',').map((g) => (
                    <View key={g}>
                      <Field
                        label={`${t('start')} ${g}`}
                        value={starts[g] ?? ''}
                        onChange={(v) => setStarts((s) => ({ ...s, [g]: v }))}
                      />
                      {packs
                        .filter((p) => p.grade === g)
                        .flatMap((p) => p.competencies)
                        .slice(0, 20)
                        .map((c) => (
                          <Button
                            key={c.id}
                            label={c.text}
                            onPress={() => setStarts((s) => ({ ...s, [g]: c.id }))}
                          />
                        ))}
                    </View>
                  ))}
                  <Body>{t('covered')}</Body>
                </View>
                <Button
                  primary
                  disabled={!ladder.canWrite}
                  label={t('next')}
                  onPress={() => void act(() => setup(false))}
                />
                <Button
                  label={t('sample')}
                  disabled={!ladder.canWrite}
                  onPress={() => void act(() => setup(true))}
                />
              </ScrollView>
            )}
            {page === 'local-ai' && <OnDeviceScreen t={t} onBack={() => setPage('settings')} />}
            {page === 'about' && <AboutScreen t={t} onBack={() => setPage('settings')} />}
            {page === 'settings' && (
              <ScrollView contentContainerStyle={styles.pad}>
                <PageTitle>{t('settings')}</PageTitle>
                <View style={styles.card}>
                  <ActionRow
                    label={t('language')}
                    detail={language === 'fil' ? 'Filipino' : 'English'}
                    icon="globe"
                    onPress={changeLanguage}
                  />
                  <Title>{t('account')}</Title>
                  <ActionRow
                    label={t('account')}
                    icon="users"
                    onPress={() => {
                      if (!authenticated || conditions.sessionExpired) setPage('auth');
                      else setMessage('saved');
                    }}
                  />
                  <ActionRow label={t('school')} icon="school" onPress={() => setPage('setup')} />
                </View>
                <View style={styles.card}>
                  <Title>{labels.device}</Title>
                  <ActionRow
                    label={(language === 'fil' ? offlineFil : offlineEn)['offline.title']}
                    icon="download"
                    onPress={openMaterials}
                  />
                  <ActionRow
                    label={t('aboutDiagnostics')}
                    icon="info"
                    onPress={() => setPage('about')}
                  />
                  {localAiBuild && (
                    <ActionRow label={t('onDeviceAi')} onPress={() => setPage('local-ai')} />
                  )}
                </View>
                <View style={styles.card}>
                  <Body>{t('dataSaver')}</Body>
                  <Switch
                    accessibilityLabel={t('dataSaver')}
                    value={conditions.dataSaver}
                    onValueChange={(v) => {
                      setConditions((c) => ({ ...c, dataSaver: v }));
                      save(async () => {
                        const p = await rt.engine.get('profile', 'profile');
                        if (p) await rt.engine.put('profile', { ...p.data, dataSaver: v });
                        else await rt.store.commit({ meta: { dataSaver: String(v) } });
                      });
                    }}
                  />
                  <Body>
                    {t('units')}: {Math.round(bytes / 1024)} KB
                  </Body>
                </View>
                <Button
                  label={t('signOut')}
                  onPress={() =>
                    void act(async () => {
                      await queue.current;
                      if (
                        (await rt.engine.status()).pending ||
                        (await rt.features.tasks.list()).some(
                          (task) => !['done', 'cancelled'].includes(task.state)
                        ) ||
                        (await Promise.all(classes.map((c) => rt.features.roster.load(c.id)))).some(
                          Boolean
                        )
                      ) {
                        setMessage('signOutNote');
                        return;
                      }
                      await rt.features.stop();
                      try {
                        await rt.client.call('auth.logout');
                      } catch (error) {
                        await rt.features.start();
                        throw error;
                      }
                      lockOfflineMaterials();
                      await SecureStore.deleteItemAsync('tala.session');
                      await SecureStore.deleteItemAsync('tala.offline-until');
                      scheduler.current?.stop();
                      await rt.engine.sync();
                      await rt.store.clear();
                      resetRuntime();
                      drafts.current = {};
                      setSelected(null);
                      setBootAttempt((n) => n + 1);
                      setAuthenticated(false);
                      await refresh();
                      setPage('auth');
                    })
                  }
                />
              </ScrollView>
            )}
            {page === 'lesson' && selected && (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pad}>
                <PageTitle>{selected.title}</PageTitle>
                {selected.aiDraft && (
                  <>
                    <Body>{t('aiDraft')}</Body>
                    <Body>{t('checkBeforeUse')}</Body>
                  </>
                )}
                {selected.placements.some(
                  (p) => classes.find((c) => c.id === p.classId)?.data.isSample
                ) && <Body>{t('sampleLabel')}</Body>}
                <Text style={styles.kicker}>
                  {t(selected.state === 'locked' ? 'locked' : 'draft')}
                </Text>
                <Button
                  primary
                  disabled={!ladder.canWrite}
                  label={t(editing ? 'save' : 'edit')}
                  onPress={() => {
                    if (editing) {
                      void queue.current.then(async () => {
                        setEditing(false);
                        await refresh();
                      });
                    } else setEditing(true);
                  }}
                />
                <Disclosure label={labels.other}>
                  <Button
                    label={t('generateLesson')}
                    disabled={!ladder.canWrite || selected.state !== 'draft'}
                    onPress={() => {
                      void queue.current.then(() => {
                        setEditing(false);
                        setPage('generation');
                      });
                    }}
                  />
                  <Button
                    label={t('postLesson')}
                    disabled={!ladder.canWrite || selected.state !== 'locked'}
                    onPress={() => setPage('post')}
                  />
                </Disclosure>
                {editing && (
                  <Field
                    label={t('title')}
                    value={selected.title}
                    editable={ladder.canWrite && selected.state !== 'locked'}
                    onChange={(title) => {
                      const next = { ...selected, title };
                      setSelected(next);
                      save(() => rt.engine.put('plan', next));
                    }}
                  />
                )}
                {currentSections.map((s) => (
                  <View key={s.id} style={styles.card}>
                    <Title>
                      {customTemplate?.sections.find((spec) => spec.key === s.data.key)?.label[
                        language
                      ] ??
                        t(s.data.key as StringKey) ??
                        s.data.key}
                    </Title>
                    <ContentEditor
                      t={t}
                      labels={Object.fromEntries(
                        classes.flatMap((c) =>
                          c.data.gradeGroups.map((g) => [g.id, `${t('group')} ${g.grade}`])
                        )
                      )}
                      value={s.data.content}
                      editable={
                        editing &&
                        ladder.canWrite &&
                        (!(selected.lock && selected.state !== 'draft') ||
                          s.data.key === 'reflection' ||
                          !!customTemplate?.sections.find((spec) => spec.key === s.data.key)
                            ?.outsideLock)
                      }
                      onChange={(content) => {
                        const next = { ...s.data, content, editedByTeacher: true };
                        drafts.current[s.id] = next;
                        setSections((old) =>
                          old.map((x) => (x.id === s.id ? { ...x, data: next } : x))
                        );
                        save(async () => {
                          if (history.current) await history.current.edit(s.data, next);
                          else await rt.engine.put('plan_section', next);
                        });
                      }}
                    />
                  </View>
                ))}
                <Button
                  disabled={!ladder.canWrite}
                  label={t(selected.state === 'locked' ? 'unlock' : 'lock')}
                  onPress={() =>
                    Alert.alert(
                      t(selected.state === 'locked' ? 'unlockAsk' : 'lockAsk'),
                      undefined,
                      [
                        { text: t('cancel'), style: 'cancel' },
                        { text: t('confirm'), onPress: () => void act(lock) },
                      ]
                    )
                  }
                />
                <Button
                  label={`${t('paper')}: ${t(paper)}`}
                  onPress={() => setPaper(paper === 'a4' ? 'long' : 'a4')}
                />
                <Button label={t('pdf')} onPress={() => void pdf()} />
                {conditions.connected && message === 'textFallback' && (
                  <Button label={t('serverPdf')} onPress={() => void pdf(true)} />
                )}
                <Button
                  disabled={!ladder.canWrite || selected.state === 'locked'}
                  label={t('restore')}
                  onPress={() =>
                    save(async () => {
                      const revisions = (await rt.engine.list('section_revision')).filter(
                        (r) => r.data.planId === selected.id
                      );
                      const revision = revisions.sort((a, b) =>
                        b.updatedAt.localeCompare(a.updatedAt)
                      )[0];
                      if (!revision) {
                        setMessage('noHistory');
                        return;
                      }
                      const section = await rt.engine.get('plan_section', revision.data.sectionId);
                      if (section) {
                        await history.current?.edit(
                          section.data,
                          {
                            ...section.data,
                            content: revision.data.content,
                            editedByTeacher: true,
                          },
                          'restore'
                        );
                      }
                    })
                  }
                />
                {conflict && <Button label={t('conflicts')} onPress={() => setPage('conflict')} />}
              </ScrollView>
            )}
            {page === 'conflict' && conflict && (
              <ScrollView contentContainerStyle={styles.pad}>
                <PageTitle>{t('conflict')}</PageTitle>
                <View style={styles.card}>
                  <Body>
                    {t('thisPhone')} · {conflict.updatedAt}
                  </Body>
                  <ContentEditor
                    value={conflict.data.content}
                    onChange={() => {}}
                    editable={false}
                    t={t}
                  />
                </View>
                <View style={styles.card}>
                  <Body>
                    {t('otherPhone')} · {conflict.conflict!.server.updatedAt}
                  </Body>
                  <ContentEditor
                    value={(conflict.conflict!.server.data as SectionData).content}
                    onChange={() => {}}
                    editable={false}
                    t={t}
                  />
                </View>
                {(['mine', 'theirs', 'both'] as const).map((choice) => (
                  <Button
                    key={choice}
                    primary={choice === 'mine'}
                    disabled={!ladder.canWrite}
                    label={t(choice)}
                    onPress={() =>
                      save(async () => {
                        await history.current?.beforeEdit(conflict.data, 'conflict');
                        await rt.engine.resolveConflict('plan_section', conflict.id, choice);
                        setPage('lesson');
                      })
                    }
                  />
                ))}
              </ScrollView>
            )}
            {page === 'preview' && pendingDay && (
              <ScrollView contentContainerStyle={styles.pad}>
                <PageTitle>{t('preview')}</PageTitle>
                <Body>{t('previewNote')}</Body>
                {previews
                  .flatMap((preview) => Object.entries(preview.moved))
                  .map(([id, m]) => (
                    <View style={styles.card} key={id}>
                      <Body>{id}</Body>
                      <Body>
                        {m.from} → {m.to}
                      </Body>
                    </View>
                  ))}
                <Body>{previews.flatMap((p) => p.dropped).join('\n')}</Body>
                {(['absorb', 'shift', 'compress'] as const).map((option) => (
                  <Button
                    key={option}
                    label={t(option)}
                    onPress={() => {
                      if (input && pendingDay)
                        setPreviews(previewNoClass(input, pendingDay, option));
                    }}
                  />
                ))}
                <Button
                  label={t('apply')}
                  primary
                  disabled={!ladder.canWrite || hasIncompatibleMoves(previews)}
                  onPress={() =>
                    save(async () => {
                      if (hasIncompatibleMoves(previews)) {
                        setMessage('conflict');
                        return;
                      }
                      if (!input || !pendingDay) return;
                      const undoRealignment = await applyPreviews(
                        rt.engine,
                        input,
                        pendingDay,
                        previews
                      );
                      setUndo(() => undoRealignment);
                      setPage('main');
                    })
                  }
                />
              </ScrollView>
            )}
            {undo && (
              <Button
                label={t('undo')}
                onPress={() =>
                  save(async () => {
                    await undo();
                    setUndo(null);
                  })
                }
              />
            )}
          </View>
        </View>
        {page === 'main' && !rail && (
          <Navigation active={tab} labels={navLabels} onSelect={chooseTab} />
        )}
      </KeyboardAvoidingView>
    </View>
  );
}
const abort = { current: null as null | (() => void) };
