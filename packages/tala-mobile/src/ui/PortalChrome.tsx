import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { colors } from '@hiraia/tala-core/tokens';
import { Brand, Icon, type IconName, styles } from './components';

export type Destination = 'week' | 'library' | 'lessons' | 'class' | 'community';
export const portalCopy = {
  en: {
    library: 'Library',
    weeklyPacks: 'Teaching packs',
    subjects: 'Science · Mathematics',
    competency: 'DepEd competency',
    freshOffline: 'Connect to sign in, or try a sample class offline.',
    browse: 'Browse teaching packs',
    libraryInfo: 'Lesson plans, teacher guides and slides for your class.',
    communityInfo: 'Find and share lessons with other teachers.',
    next: 'Up next',
    previousWeek: 'Previous week',
    nextWeek: 'Next week',
    thisWeek: 'This Week',
    thisDay: 'Today',
    weekOf: 'Week of',
    actions: 'Planning tools',
    marks: 'Mark this session',
    allLessons: 'Your lessons',
    grade: 'Grade',
    groups: 'Grade levels',
    school: 'School and school year',
    materials: 'Offline materials',
    sync: 'Sync status',
    offline: 'Offline',
    synced: 'Up to date',
    waiting: 'Waiting to sync',
    account: 'Account',
    language: 'Language',
    device: 'On this device',
    noUpcoming: 'No sessions scheduled this week.',
    available: 'Available on this phone',
    addClass: 'Add a class',
    otherClasses: 'Classes',
    schedule: 'Schedule',
    notes: 'Lesson details',
    guide: 'Teacher guide',
    import: 'Import and review class list',
    privacy: 'Privacy and sharing',
    by: 'by Hiraia',
    other: 'Other options',
    prev: 'Back',
  },
  fil: {
    library: 'Library',
    weeklyPacks: 'Mga teaching pack',
    subjects: 'Agham · Matematika',
    competency: 'Kasanayang pampagkatuto ng DepEd',
    freshOffline: 'Kumonekta para mag-sign in, o subukan ang halimbawang klase nang offline.',
    browse: 'Tingnan ang mga teaching pack',
    libraryInfo: 'Mga banghay-aralin, gabay ng guro at slide para sa iyong klase.',
    communityInfo: 'Maghanap at magbahagi ng mga aralin sa ibang guro.',
    next: 'Susunod',
    previousWeek: 'Nakaraang linggo',
    nextWeek: 'Susunod na linggo',
    thisWeek: 'Ngayong linggo',
    thisDay: 'Ngayon',
    weekOf: 'Linggo ng',
    actions: 'Mga gamit sa pagpaplano',
    marks: 'Itala ang sesyong ito',
    allLessons: 'Mga aralin mo',
    grade: 'Baitang',
    groups: 'Mga baitang',
    school: 'Paaralan at taong panuruan',
    materials: 'Mga materyal na offline',
    sync: 'Katayuan ng sync',
    offline: 'Offline',
    synced: 'Napapanahon',
    waiting: 'Naghihintay ng sync',
    account: 'Account',
    language: 'Wika',
    device: 'Sa teleponong ito',
    noUpcoming: 'Walang nakaiskedyul na sesyon ngayong linggo.',
    available: 'Naka-save sa teleponong ito',
    addClass: 'Magdagdag ng klase',
    otherClasses: 'Mga klase',
    schedule: 'Iskedyul',
    notes: 'Mga detalye ng aralin',
    guide: 'Gabay ng guro',
    import: 'I-import at suriin ang listahan ng klase',
    privacy: 'Privacy at pagbabahagi',
    by: 'ng Hiraia',
    other: 'Iba pang opsyon',
    prev: 'Bumalik',
  },
} as const;
export type PortalLabels = (typeof portalCopy)[keyof typeof portalCopy];
const items: ReadonlyArray<[Destination, IconName]> = [
  ['week', 'calendar'],
  ['library', 'book'],
  ['lessons', 'lessons'],
  ['class', 'school'],
];
function HeadAction({
  name,
  label,
  onPress,
  showLabel = false,
}: {
  name: IconName;
  label: string;
  onPress: () => void;
  showLabel?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        minWidth: 48,
        paddingHorizontal: 5,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <Icon name={name} size={21} />
      {showLabel && (
        <Text style={[styles.meta, { fontSize: 12, lineHeight: 16, color: colors.forest }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}
export function PortalHeader({
  auth,
  back,
  onBack,
  backLabel,
  settings,
  onSettings,
  sync,
  onSync,
  online,
  language,
  onLanguage,
}: {
  auth: boolean;
  back: boolean;
  onBack: () => void;
  backLabel: string;
  settings: string;
  onSettings: () => void;
  sync: string;
  onSync: () => void;
  online: boolean;
  language: 'en' | 'fil';
  onLanguage: () => void;
}) {
  return (
    <View
      style={{
        minHeight: 57,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        gap: 8,
        backgroundColor: colors.white,
        borderBottomWidth: 1,
        borderColor: colors.hairline,
      }}
    >
      <View style={styles.horizontal}>
        {back && <HeadAction name="chevronLeft" label={backLabel} onPress={onBack} />}
        <Brand />
      </View>
      {auth ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={language === 'en' ? 'Filipino' : 'English'}
          onPress={onLanguage}
          style={{ minWidth: 60, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={[styles.body, { color: colors.talaTeal, fontWeight: '700' }]}>
            {language === 'en' ? 'FIL' : 'EN'}
          </Text>
        </Pressable>
      ) : (
        <View style={styles.horizontal}>
          <HeadAction name={online ? 'checkCircle' : 'alert'} label={sync} onPress={onSync} />
          <HeadAction name="settings" label={settings} onPress={onSettings} showLabel />
        </View>
      )}
    </View>
  );
}
export function Navigation({
  active,
  onSelect,
  labels,
  rail = false,
}: {
  active: Destination;
  onSelect: (key: Destination) => void;
  labels: Record<Destination, string>;
  rail?: boolean;
}) {
  const list = rail
    ? [...items.slice(0, 3), ['community', 'users'] as [Destination, IconName], items[3]!]
    : items;
  const content = list.map(([key, icon]) => {
    const selected = active === key || (!rail && key === 'library' && active === 'community');
    const color = selected ? (rail ? colors.white : colors.talaTeal) : colors.forest;
    return (
      <Pressable
        key={key}
        accessibilityRole="tab"
        accessibilityLabel={labels[key]}
        accessibilityState={{ selected }}
        onPress={() => onSelect(key)}
        style={({ pressed }) => [
          rail
            ? {
                minHeight: 50,
                flexDirection: 'row',
                gap: 12,
                paddingHorizontal: 12,
                borderRadius: 10,
              }
            : {
                flex: 1,
                minHeight: 56,
                gap: 2,
                paddingVertical: 5,
                paddingHorizontal: 2,
                borderTopWidth: 2,
                borderTopColor: selected ? colors.talaTeal : 'transparent',
              },
          {
            alignItems: 'center',
            justifyContent: rail ? 'flex-start' : 'center',
            backgroundColor:
              rail && selected ? colors.talaTeal : pressed ? colors.cream : colors.white,
          },
        ]}
      >
        <Icon name={icon} color={color} size={rail ? 22 : 23} />
        <Text
          style={{
            fontSize: rail ? 16 : 13,
            lineHeight: rail ? 22 : 17,
            fontWeight: selected ? '700' : '500',
            color,
            textAlign: rail ? 'left' : 'center',
            flexShrink: 1,
          }}
        >
          {labels[key]}
        </Text>
      </Pressable>
    );
  });
  if (rail)
    return (
      <ScrollView
        style={{
          maxWidth: 184,
          minWidth: 166,
          backgroundColor: colors.white,
          borderRightWidth: 1,
          borderColor: colors.hairline,
        }}
        contentContainerStyle={{ padding: 12, gap: 6 }}
      >
        {content}
      </ScrollView>
    );
  return <View style={[styles.nav, { flexDirection: 'row' }]}>{content}</View>;
}
