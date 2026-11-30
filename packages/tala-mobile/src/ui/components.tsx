import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fonts, sizes } from '@hiraia/tala-core/tokens';

const art = {
  calendar: require('../../assets/portal/calendar.png'),
  book: require('../../assets/portal/book.png'),
  lessons: require('../../assets/portal/lessons.png'),
  school: require('../../assets/portal/school.png'),
  users: require('../../assets/portal/users.png'),
  settings: require('../../assets/portal/settings.png'),
  chevronLeft: require('../../assets/portal/chevronLeft.png'),
  chevronRight: require('../../assets/portal/chevronRight.png'),
  chevronDown: require('../../assets/portal/chevronDown.png'),
  chevronUp: require('../../assets/portal/chevronUp.png'),
  checkCircle: require('../../assets/portal/checkCircle.png'),
  download: require('../../assets/portal/download.png'),
  alert: require('../../assets/portal/alert.png'),
  info: require('../../assets/portal/info.png'),
  plus: require('../../assets/portal/plus.png'),
  file: require('../../assets/portal/file.png'),
  pencil: require('../../assets/portal/pencil.png'),
  globe: require('../../assets/portal/globe.png'),
} as const;
export type IconName = keyof typeof art;
export function Icon({
  name,
  size = 22,
  color = colors.forest,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return (
    <Image
      accessible={false}
      importantForAccessibility="no"
      source={art[name]}
      resizeMode="contain"
      style={{ width: size, height: size, tintColor: color }}
    />
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  body: {
    fontSize: sizes.textBody,
    lineHeight: sizes.lineHeightBody,
    color: colors.forest,
    flexShrink: 1,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: sizes.textTitle,
    lineHeight: 28,
    color: colors.forest,
    flexShrink: 1,
  },
  display: {
    fontFamily: fonts.display,
    fontSize: sizes.textDisplay,
    lineHeight: 35,
    color: colors.forest,
    flexShrink: 1,
  },
  meta: { color: colors.forestMuted, fontSize: sizes.textSmall, lineHeight: 20, flexShrink: 1 },
  kicker: {
    color: colors.talaTeal,
    fontWeight: '700',
    fontSize: 13,
    letterSpacing: 1,
    lineHeight: 19,
    textTransform: 'uppercase',
  },
  card: {
    padding: sizes.space.lg,
    backgroundColor: colors.white,
    borderRadius: sizes.radius,
    borderWidth: 1,
    borderColor: colors.hairline,
    gap: sizes.touchGap,
  },
  input: {
    fontSize: sizes.textBody,
    lineHeight: sizes.lineHeightBody,
    color: colors.forest,
    backgroundColor: colors.white,
    minHeight: sizes.touchTarget,
    paddingHorizontal: sizes.space.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: sizes.radiusSmall,
    textAlignVertical: 'top',
  },
  button: {
    minHeight: sizes.touchTarget,
    paddingHorizontal: sizes.space.lg,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    borderRadius: sizes.radiusSmall,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.white,
  },
  primary: { backgroundColor: colors.talaTeal, borderColor: colors.talaTeal },
  row: { gap: sizes.touchGap },
  pad: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    paddingHorizontal: sizes.space.lg,
    paddingVertical: 20,
    gap: 12,
  },
  nav: { backgroundColor: colors.white, borderTopWidth: 1, borderColor: colors.hairline },
  placeholder: {
    height: sizes.touchTarget,
    borderRadius: sizes.radiusSmall,
    backgroundColor: colors.placeholder,
  },
  horizontal: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  rule: { borderBottomWidth: 1, borderColor: colors.hairline },
  focus: { borderColor: colors.talaTeal, borderWidth: 2 },
  brand: { minHeight: 48, flexDirection: 'row', gap: 8, alignItems: 'center' },
});
export function Body({ children }: React.PropsWithChildren) {
  return <Text style={styles.body}>{children}</Text>;
}
export function Meta({ children }: React.PropsWithChildren) {
  return <Text style={styles.meta}>{children}</Text>;
}
export function Title({ children }: React.PropsWithChildren) {
  return (
    <Text accessibilityRole="header" style={styles.title}>
      {children}
    </Text>
  );
}
export function PageTitle({ children }: React.PropsWithChildren) {
  return (
    <Text accessibilityRole="header" style={styles.display}>
      {children}
    </Text>
  );
}
export function Brand() {
  return (
    <View style={styles.brand} accessible accessibilityLabel="Tala">
      <Image
        accessible={false}
        source={require('../../assets/portal/glyph.png')}
        resizeMode="contain"
        style={{ width: 26, height: 28 }}
      />
      <Image
        accessible={false}
        source={require('../../assets/portal/wordmark.png')}
        resizeMode="contain"
        style={{ width: 54, height: 23 }}
      />
    </View>
  );
}
type Action = {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  icon?: IconName;
};
export function Button({ label, onPress, primary, disabled, icon }: Action) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        focused && styles.focus,
        { opacity: disabled ? 0.48 : pressed ? 0.78 : 1 },
      ]}
    >
      {icon && <Icon name={icon} color={primary ? colors.white : colors.talaTeal} />}
      <Text
        style={[
          styles.body,
          { fontWeight: '600', textAlign: 'center', color: primary ? colors.white : colors.forest },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function ActionRow({
  label,
  onPress,
  icon,
  detail,
  disabled,
}: Action & { detail?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 52,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 10,
          paddingHorizontal: 12,
          backgroundColor: pressed ? colors.cream : colors.white,
          opacity: disabled ? 0.5 : 1,
        },
        styles.rule,
      ]}
    >
      {icon && <Icon name={icon} color={colors.talaTeal} />}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.body, { fontWeight: '500' }]}>{label}</Text>
        {detail && <Meta>{detail}</Meta>}
      </View>
      <Icon name="chevronRight" size={18} color={colors.forestMuted} />
    </Pressable>
  );
}
export function Notice({
  children,
  warning = false,
}: React.PropsWithChildren<{ warning?: boolean }>) {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: warning ? '#F2E3BD' : colors.white,
        borderRadius: 12,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 9,
        padding: 12,
        borderColor: colors.hairline,
        borderWidth: 1,
      }}
    >
      <Icon
        size={19}
        name={warning ? 'alert' : 'info'}
        color={warning ? colors.brick : colors.talaTeal}
      />
      <View style={{ flex: 1 }}>
        <Body>{children}</Body>
      </View>
    </View>
  );
}
export function Disclosure({
  label,
  children,
  initial = false,
}: React.PropsWithChildren<{ label: string; initial?: boolean }>) {
  const [open, setOpen] = useState(initial);
  return (
    <View style={[styles.card, { paddingVertical: 0 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={{ minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <Text style={[styles.body, { fontWeight: '600', flex: 1 }]}>{label}</Text>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={20} />
      </Pressable>
      {open && <View style={{ paddingBottom: 14, gap: 10 }}>{children}</View>}
    </View>
  );
}
export function Field({
  label,
  value,
  onChange,
  multiline = false,
  secure = false,
  editable = true,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  secure?: boolean;
  editable?: boolean;
  inputMode?: 'text' | 'email' | 'numeric';
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 5 }}>
      <Text style={[styles.body, { fontWeight: '600' }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[
          styles.input,
          multiline && { minHeight: 88 },
          focus && styles.focus,
          !editable && { opacity: 0.7 },
        ]}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        secureTextEntry={secure}
        editable={editable}
        inputMode={inputMode}
        autoCapitalize={secure || inputMode === 'email' ? 'none' : 'sentences'}
        autoCorrect={!secure && inputMode !== 'email'}
        selectionColor={colors.talaTeal}
      />
    </View>
  );
}
