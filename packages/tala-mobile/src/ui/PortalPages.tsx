import React from 'react';
import { Image, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { colors, fonts } from '@hiraia/tala-core/tokens';
import { Body, Button, Icon, Meta, PageTitle, Title, styles } from './components';
import type { PortalLabels } from './PortalChrome';

export function displayDate(iso: string, language: 'en' | 'fil', long = false) {
  const date = new Date(iso + 'T12:00:00Z');
  return new Intl.DateTimeFormat(language === 'fil' ? 'fil-PH' : 'en-PH', {
    timeZone: 'Asia/Manila',
    ...(long ? { weekday: 'long' as const } : {}),
    month: long ? 'long' : 'short',
    day: 'numeric',
  }).format(date);
}
function WeekArrow({
  next,
  label,
  onPress,
}: {
  next?: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 48,
        minHeight: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: colors.hairline,
        backgroundColor: pressed ? colors.cream : colors.white,
      })}
    >
      <Icon name={next ? 'chevronRight' : 'chevronLeft'} size={21} />
    </Pressable>
  );
}
export function WeekOpening({
  title,
  start,
  end,
  language,
  labels,
  onPrevious,
  onNext,
  heroDate,
  sessions,
  termWeek,
  children,
}: React.PropsWithChildren<{
  title: string;
  start: string;
  end: string;
  language: 'en' | 'fil';
  labels: PortalLabels;
  onPrevious: () => void;
  onNext: () => void;
  heroDate?: string;
  sessions: number;
  termWeek: { term: number; week: number } | null;
}>) {
  return (
    <View style={{ gap: 14, paddingBottom: 4 }}>
      <PageTitle>{title}</PageTitle>
      <View style={[styles.horizontal, { justifyContent: 'space-between' }]}>
        <WeekArrow label={labels.previousWeek} onPress={onPrevious} />
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.kicker, { flexShrink: 1, textAlign: 'center' }]}
        >
          {displayDate(start, language)} – {displayDate(end, language)}
          {termWeek &&
            '\n' +
              (language === 'fil' ? 'Termino ' : 'Term ') +
              termWeek.term +
              ' · ' +
              (language === 'fil' ? 'Linggo ' : 'Week ') +
              termWeek.week}
        </Text>
        <WeekArrow next label={labels.nextWeek} onPress={onNext} />
      </View>
      {children}
      {heroDate ? (
        <View style={{ backgroundColor: colors.forest, borderRadius: 16, padding: 18, gap: 7 }}>
          <View style={styles.horizontal}>
            <Icon name="calendar" color={colors.yellow} size={17} />
            <Text style={[styles.kicker, { color: colors.yellow }]}>{labels.next}</Text>
          </View>
          <Text
            accessibilityRole="header"
            style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 31, color: colors.white }}
          >
            {displayDate(heroDate, language, true)}
          </Text>
          <Text style={[styles.body, { color: colors.cream }]}>
            {sessions}{' '}
            {language === 'fil'
              ? 'sesyon'
              : 'scheduled ' + (sessions === 1 ? 'session' : 'sessions')}
          </Text>
        </View>
      ) : (
        <View style={styles.card}>
          <Body>{labels.noUpcoming}</Body>
        </View>
      )}
    </View>
  );
}
export function LibraryHome({
  labels,
  community,
  onOpen,
  onCommunity,
}: {
  labels: PortalLabels;
  community: string;
  onOpen: () => void;
  onCommunity: () => void;
}) {
  const wide = useWindowDimensions().width >= 840;
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.kicker}>{labels.subjects}</Text>
      <PageTitle>{labels.weeklyPacks}</PageTitle>
      <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
        {wide && (
          <View style={{ width: '100%', height: 148, overflow: 'hidden' }}>
            <Image
              source={require('../../assets/portal/library.jpg')}
              accessible={false}
              resizeMode="cover"
              style={{ width: '100%', height: '100%', backgroundColor: colors.cream }}
            />
          </View>
        )}
        <View style={{ padding: 16, gap: 10 }}>
          <Title>{labels.materials}</Title>
          <Body>{labels.libraryInfo}</Body>
          <Button primary icon="book" label={labels.browse} onPress={onOpen} />
        </View>
      </View>
      <View style={styles.card}>
        <View style={styles.horizontal}>
          <Icon name="users" color={colors.talaTeal} />
          <Title>{community}</Title>
        </View>
        <Meta>{labels.communityInfo}</Meta>
        <Button label={community} onPress={onCommunity} />
      </View>
    </ScrollView>
  );
}
