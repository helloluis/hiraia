import { V05_RC } from '../voice/v05/runtime';
import {
  initializeProfiles,
  useProfiles,
  finishProfileOnboarding,
  completeProfileChoice,
  beginProfileSession,
} from '../profiles';
import { ProfilePicker } from '../profiles/ProfilePicker';
import { AssessmentScreen } from '../assessment/AssessmentScreen';
import { useAssessmentStore } from '../assessment/store';
import { AppState, Text, Pressable } from 'react-native';
import { startImageDownloads } from '../images/installer';
import { startVoiceDownloads } from '../voice/downloads';
import { startSemanticPrefetch } from '../engine/semanticPrefetch';
import { startTelemetry } from '../telemetry';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { OnboardingCarousel } from '../components/onboarding/OnboardingCarousel';
import { TITLE_EXIT_MS, TitleScreen } from '../components/TitleScreen';
import { preloadVoice } from '../speech';
import { useCardStore } from '../store/cardStore';
import { useEngineStore } from '../store/engineStore';
import { startUpdateChecks } from '../store/updateStore';
import { UpdateBanner } from '../components/UpdateBanner';
import { colors, fontAssets } from '../theme';

// Hold the native splash (the icon on ink, see the expo-splash-screen plugin in app.json)
// until the TitleScreen — the same mark on the same ink — has painted; it releases the
// splash itself, one frame after layout. Module scope on purpose: it has to run before
// expo-router's own auto-hide gets a look in.
//
// NOTE the plugin entry in app.json is load-bearing: with only the legacy `expo.splash` key
// the Android MainActivity never registers SplashScreenManager, and both this call and
// hideAsync() are no-ops — the OS drops its starting window on the activity's first (empty)
// frame and the app flashes its window background before JS paints.
void SplashScreen.preventAutoHideAsync();

/**
 * Belt for the held splash: if the TitleScreen never lays out (a throw during the first
 * render lands in the router's error boundary UNDER the held splash), the splash is
 * released anyway so a broken boot shows its error instead of a frozen icon. Idempotent —
 * the TitleScreen's own hide normally fires long before this.
 */
const SPLASH_HOLD_MAX_MS = 4000;

/**
 * How long the title stays up at MINIMUM, from mount. A warm start can be ready in a couple
 * of hundred ms, and a title that flashes and peels before the eye has settled reads as a
 * glitch; a short hold lets the complete mark settle before the sheet is thrown.
 */
const TITLE_MIN_MS = 500;
/**
 * Safety net: whatever the readiness signals do, the title is thrown after this long — the
 * feed underneath has its own not-yet-hydrated state and the app must never strand behind
 * a splash. Generous, because a cold first install copies the card database on this path.
 */
const TITLE_MAX_MS = 15000;

/** The title sheet: on show, in flight, or unmounted. */
type TitlePhase = 'shown' | 'exiting' | 'gone';

export default function RootLayout() {
  const profiles = useProfiles();
  const [profileError, setProfileError] = useState(false);
  const [profileGateReady, setProfileGateReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => void beginProfileSession()
      .then(() => { if (alive) setProfileGateReady(true); })
      .catch(() => { if (alive) setProfileError(true); });
    check();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => { alive = false; subscription.remove(); };
  }, []);
  // LaBSE search files for every phone that can hold them, from launch, whatever the profile
  // state: the files are shared by every profile, and a donated phone that leaves the
  // warehouse without them must still fetch them at school. See engine/semanticPrefetch.ts.
  useEffect(() => startSemanticPrefetch(), []);
  useEffect(() => {
    if (!profileGateReady || !profiles.ready || !profiles.hasChoice || profiles.choosing) return;
    // Always start: this is what starts classroom (Tala) enrolment and sync. An RC build withholds
    // only uploads; skipping the start broke QR and typed-code joining in 0.5.0 Candidate.
    return startTelemetry({ uploads: !V05_RC });
  }, [profileGateReady, profiles.ready, profiles.hasChoice, profiles.choosing]);
  useEffect(() => {
    if (!profileGateReady || !profiles.ready || !profiles.hasChoice || profiles.choosing) return;
    let alive = true;
    let stop: (() => void) | undefined;
    void initializeProfiles()
      .then(() => {
        if (alive) {
          const images = startImageDownloads();
          const voices = V05_RC ? () => {} : startVoiceDownloads();
          stop = () => { images(); voices(); };
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, [profileGateReady, profiles.ready, profiles.hasChoice, profiles.choosing]);
  const bootstrap = useEngineStore((s) => s.bootstrap);
  const changeLanguage = useEngineStore((s) => s.changeLanguage);
  const bootstrapped = useEngineStore((s) => s.bootstrapped);
  const language = useEngineStore((s) => s.language);
  const assessmentOpen = useAssessmentStore((s) => !!s.activeSession || !!s.results);
  // Warm the read-aloud voice the moment a language exists — at every launch, and during
  // onboarding right after slide 1's pick, so the one-time copy-out-of-the-APK and the
  // onnxruntime session load run while the kid is still choosing a grade instead of after
  // their first tap on the speaker (measured cold: seconds of dead silence).
  useEffect(() => {
    if (language) preloadVoice(language);
  }, [language]);
  const onboardingActive = useEngineStore((s) => s.onboardingActive);
  const setOnboardingActive = useEngineStore((s) => s.setOnboardingActive);
  useEffect(() => {
    // A chosen assessment is durable before onboarding is retired. This also completes
    // onboarding if the process stopped between those two saves.
    if (!assessmentOpen || !onboardingActive) return;
    void finishProfileOnboarding()
      .then(() => {
        setProfileError(false);
        setOnboardingActive(false);
      })
      .catch(() => setProfileError(true));
  }, [assessmentOpen, onboardingActive, setOnboardingActive]);
  const isReady = useEngineStore((s) => s.isReady);
  const engineError = useEngineStore((s) => s.error);
  const hydrated = useCardStore((s) => s.hydrated);
  const [fontsLoaded] = useFonts(fontAssets);

  // bootstrap() resolves the saved language and nothing more — it deliberately does NOT
  // load the engine. See the note below the effects.

  useEffect(() => {
    // Resolve the saved language. The engine is NOT started here — it loads only when
    // something needs it (the feed's search field, or onboarding's language pick).
    if (profileGateReady && profiles.ready && profiles.hasChoice && !profiles.choosing && !bootstrapped)
      void bootstrap();
  }, [bootstrap, profileGateReady, profiles.ready, profiles.hasChoice, profiles.choosing, bootstrapped]);

  // The warm-up loader NO LONGER covers the app.
  //
  // Measured on the target device: `warm-up complete (77835ms)` — 78 seconds of sleeping cat
  // before anything was reachable. But the card feed is entirely ZERO-MODEL: local card data
  // and bundled images, no LLM. The only things that need the engine are the feed's search
  // box and the reward-card text. Blocking the whole app on a model the home screen never
  // calls made the first minute and a half of every cold start dead air.
  //
  // The loading state now lives INSIDE the one control that is actually unavailable — the
  // search field renders a quiet warming state and only offers its placeholder once the
  // engine is ready (see CardFeedScreen).
  //
  // Nothing raises the overlay any more, and that is correct rather than an oversight:
  //   - it was already gated on !onboardingActive, so it never covered first launch;
  //   - the feed is zero-model and now says so in the search field.
  // Its ONLY job was the returning-user warm-up, which is the thing being removed. The
  // component is left in the tree unused rather than deleted — the sleeping-cat wake
  // sequence is brand work worth keeping available — but it is no longer wired here.
  void isReady;
  void engineError;

  // ---- the title sheet ----
  //
  // The TitleScreen (the complete gold glyph on ink) covers the app from the first
  // JS frame until it is FULLY loaded, then peels off toward the top-right like a swiped
  // card. "Fully loaded" is two signals, by path:
  //   - feed path (a returning reader): fonts + bootstrap AND cardStore.hydrated. The feed
  //     kicks hydrate() itself when it mounts, so the Stack has to be rendered UNDER the
  //     title as soon as the shell is ready — hydration runs while the glyph is still visible.
  //   - first profile choice: fonts + profile storage, without opening any profile database.
  //   - tutorial: fonts + bootstrap. The carousel is the next thing to show,
  //     and the feed deliberately does not hydrate under it (the grade picked there weights
  //     the first draw), so waiting on `hydrated` would strand the title.
  // The LLM is not part of readiness — the feed is zero-model; the search field carries its
  // own progress bar.
  const shellReady = profileGateReady && fontsLoaded && bootstrapped && profiles.ready && !profiles.requiresChoice;
  const pickerReady = profileGateReady && fontsLoaded && profiles.ready && profiles.choosing;
  const appReady = pickerReady || (shellReady && (onboardingActive || hydrated));
  const onFirstChoice = useCallback(async () => {
    // The picker remains painted while the new profile's settings load. No JS reload,
    // and no guest database, engine or image download is started before this first choice
    // (the LaBSE prefetch above is shared by every profile and deliberately runs from launch).
    await bootstrap();
    completeProfileChoice();
  }, [bootstrap]);
  const [title, setTitle] = useState<TitlePhase>('shown');
  const titleShownAt = useRef(Date.now());

  useEffect(() => {
    const timer = setTimeout(() => void SplashScreen.hideAsync(), SPLASH_HOLD_MAX_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (title !== 'shown') return;
    const elapsed = Date.now() - titleShownAt.current;
    const wait = appReady
      ? Math.max(0, TITLE_MIN_MS - elapsed) // ready: hold to the minimum, then throw
      : Math.max(0, TITLE_MAX_MS - elapsed); // not ready: the safety net
    const timer = setTimeout(() => setTitle('exiting'), wait);
    return () => clearTimeout(timer);
  }, [appReady, title]);

  // Belt to the flight's own completion callback: if the sheet is thrown and never reports
  // back (a cancelled animation, a remount mid-flight), it is dropped anyway.
  useEffect(() => {
    if (title !== 'exiting') return;
    const timer = setTimeout(() => setTitle('gone'), TITLE_EXIT_MS + 400);
    return () => clearTimeout(timer);
  }, [title]);

  const onTitleGone = useCallback(() => setTitle('gone'), []);

  // In-app update check (the feed's "Update available!" ribbon): starts ONLY once the feed
  // is hydrated AND the title sheet is gone, so the manifest fetch can never sit in front of
  // the first paint. The store defers it further behind InteractionManager and keeps the
  // 6-hourly foreground cadence itself — see store/updateStore.ts for the full gating.
  useEffect(() => {
    if (title !== 'gone' || !hydrated) return;
    if (!V05_RC) return startUpdateChecks();
  }, [title, hydrated]);

  return (
    <GestureHandlerRootView style={styles.root}>
      {/* Light content over the title's ink; the app's own dark-on-paper style after. */}
      <StatusBar
        style={title !== 'gone' || profiles.choosing || onboardingActive ? 'light' : 'dark'}
      />

      {/* The update bar sits ABOVE the navigator in the root column, so every screen —
          feed, sidebar, activity — is pushed down under it while it shows. Suppressed
          during onboarding: a first-launch reader has nothing older to update. */}
      {shellReady && !onboardingActive && !profiles.choosing && !assessmentOpen && <UpdateBanner />}

      {/* The Stack mounts as soon as fonts + bootstrap are in — under the title — so the
          feed can start hydrating while the glyph is still visible. */}
      {shellReady && (
        <Stack
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}
        >
          <Stack.Screen name="(tabs)" />
        </Stack>
      )}

      {/* First launch (no language yet) OR Settings → "show tutorial": the onboarding
          carousel. Slide-1 pick calls changeLanguage() — which loads the engine / starts
          the model download — so the wait overlaps the rest of the tutorial. */}
      {shellReady && onboardingActive && !profiles.choosing && (
        <OnboardingCarousel
          initialLanguage={language}
          onPickLanguage={changeLanguage}
          onFinish={() => {
            void finishProfileOnboarding()
              .then(() => {
                setProfileError(false);
                setOnboardingActive(false);
              })
              .catch(() => setProfileError(true));
          }}
        />
      )}

      {pickerReady && (
        <ProfilePicker onFirstChoice={onFirstChoice} onCancel={() => setOnboardingActive(false)} />
      )}
      {profileError && (
        <Pressable
          style={{
            position: 'absolute',
            bottom: 30,
            left: 16,
            right: 16,
            padding: 16,
            backgroundColor: '#f4ead5',
          }}
          onPress={() => {
            void beginProfileSession()
              .then(() => {
                setProfileError(false);
                setProfileGateReady(true);
              })
              .catch(() => setProfileError(true));
          }}
        >
          <Text>Could not save or load profiles. Tap to retry, or try Start again.</Text>
        </Pressable>
      )}

      {/* The title sheet, last in the tree so it sits over everything until it is thrown. */}
      {title !== 'gone' && <TitleScreen exiting={title === 'exiting'} onGone={onTitleGone} />}

      {shellReady && profiles.hasChoice && !profiles.choosing && <AssessmentScreen />}

      {/* Engine warm-up (started in bootstrap): sleeping-cat loader until isReady. */}
    </GestureHandlerRootView>
  );
}

const styles = {
  // Paper: it is what the sheet reveals as it tilts off (the feed's own ground), and the
  // title covers the root edge-to-edge until then, so nothing else ever shows through.
  root: { flex: 1, backgroundColor: colors.paper },
};
