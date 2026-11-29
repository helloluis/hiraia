import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Language } from '@hiraia/shared';
import { Wordmark } from '../components/brand/Wordmark';
import { uiStrings } from '../config/strings';
import { card, fonts } from '../theme';
import { greetingWords, startGreetingCycle } from './greetingCycle';

export function ProfileGreeting({ language, paused = false }: { language: Language | null; paused?: boolean }) {
  const words = useMemo(() => greetingWords(language), [language]);
  const [index, setIndex] = useState(0);
  // Stay still until the OS preferences have been read. No initial animation flash.
  const [reduceMotion, setReduceMotion] = useState(true);
  const [screenReader, setScreenReader] = useState(true);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const opacity = useRef(new Animated.Value(1)).current;
  const { fontScale } = useWindowDimensions();
  useEffect(() => {
    let mounted = true;
    let motionChanged = false, readerChanged = false;
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      motionChanged = true; setReduceMotion(value);
    });
    const reader = AccessibilityInfo.addEventListener('screenReaderChanged', value => {
      readerChanged = true; setScreenReader(value);
    });
    const app = AppState.addEventListener('change', value => setActive(value === 'active'));
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted && !motionChanged) setReduceMotion(value);
    }).catch(() => {});
    void AccessibilityInfo.isScreenReaderEnabled().then(value => {
      if (mounted && !readerChanged) setScreenReader(value);
    }).catch(() => {});
    return () => { mounted = false; motion.remove(); reader.remove(); app.remove(); };
  }, []);
  const animate = active && !paused && !reduceMotion && !screenReader;
  useEffect(() => {
    setIndex(0); opacity.setValue(1);
    if (!animate) return;
    return startGreetingCycle({
      count: words.length,
      show: setIndex,
      fade: (toValue, duration, done) => {
        const animation = Animated.timing(opacity, { toValue, duration, useNativeDriver: true, isInteraction: false });
        animation.start(({ finished }) => { if (finished) done(); });
        return () => animation.stop();
      },
      later: (fn, ms) => { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); },
    });
  }, [animate, words, opacity]);
  const t = uiStrings(language);
  return (
    <View style={styles.header}>
      <View style={styles.brand}><Wordmark size={52} color={card.stock} /></View>
      <View style={[styles.greetingBox, { height: 76 * fontScale }]}
        accessible accessibilityRole="header" accessibilityLabel={words[0]} accessibilityLiveRegion="none">
        <Animated.View accessible={false} importantForAccessibility="no-hide-descendants"
          style={[styles.greetingRow, { opacity }]}>
          <Text accessible={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}
            style={styles.greeting}>{words[animate ? index : 0]}</Text>
          {/* Vector smile: no color-emoji fallback; stroke/fill use the exact text color. */}
          <Svg width={28 * fontScale} height={28 * fontScale} viewBox="0 0 24 24"
            accessible={false} importantForAccessibility="no-hide-descendants">
            <Circle cx={12} cy={12} r={9} fill="none" stroke={card.sage} strokeWidth={1.5} />
            <Circle cx={9} cy={9} r={0.9} fill={card.sage} />
            <Circle cx={15} cy={9} r={0.9} fill={card.sage} />
            <Path d="M8 13 Q12 18 16 13" fill="none" stroke={card.sage} strokeWidth={1.5} strokeLinecap="round" />
          </Svg>
        </Animated.View>
      </View>
      <Text style={styles.prompt}>{t.profilePickPrompt}</Text>
    </View>
  );
}
const styles = StyleSheet.create({
  header: { alignItems: 'center', marginBottom: 24 },
  brand: { marginBottom: 32 },
  greetingBox: { width: '100%', justifyContent: 'center', alignItems: 'center' },
  greetingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, maxWidth: '100%' },
  greeting: { fontFamily: fonts.slab, fontSize: 44, lineHeight: 60, color: card.sage, textAlign: 'center', flexShrink: 1 },
  prompt: { fontFamily: fonts.cardBody, fontSize: 18, lineHeight: 26, color: card.stock, textAlign: 'center', marginTop: 8 },
});
