import { useRef, useState } from 'react';
import { reloadAppAsync } from 'expo';
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal,
  Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useProfiles, selectFirstProfile, selectProfile, cancelProfileChoice, cleanFirstName } from './index';
import { drainTelemetryWrites } from '../telemetry';
import { card, fonts } from '../theme';
import { useEngineStore } from '../store/engineStore';
import { ProfileGreeting } from './ProfileGreeting';

export function ProfilePicker({ onCancel, onFirstChoice }: {
  onCancel: () => void;
  onFirstChoice: () => Promise<void>;
}) {
  const state = useProfiles();
  const language = useEngineStore(s => s.language);
  const choices = useRef(state.profiles).current;
  const canCancel = useRef(state.hasChoice && !state.requiresChoice).current;
  const addButton = useRef<View>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [restart, setRestart] = useState(false);
  const [firstChoiceSaved, setFirstChoiceSaved] = useState(false);
  const closePicker = () => {
    if (!busy) { cancelProfileChoice(); onCancel(); }
  };
  const closeForm = () => {
    if (busy) return;
    setAdding(false);
    Keyboard.dismiss();
    requestAnimationFrame(() => addButton.current?.focus());
  };
  const choose = async (id: string | null, firstName?: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    Keyboard.dismiss();
    try {
      if (!state.hasChoice || firstChoiceSaved) {
        if (!firstChoiceSaved) {
          await selectFirstProfile(firstName);
          setFirstChoiceSaved(true);
        }
        await onFirstChoice();
        return;
      }
      await drainTelemetryWrites();
      await selectProfile(id, firstName);
      setRestart(true);
      await drainTelemetryWrites();
      await reloadAppAsync();
    } catch {
      setError('Could not continue. Please try again.');
      setBusy(false);
    }
  };
  const icon = (label: string, glyph: string, action: () => void, disabled = busy) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled }} disabled={disabled} onPress={action} style={styles.icon}>
      <Text style={styles.iconText}>{glyph}</Text>
    </Pressable>
  );
  const feedback = () => (
    <>
      {busy && <ActivityIndicator accessibilityLabel="Opening profile" color={card.stock} />}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {firstChoiceSaved && !busy && !!error && icon('Continue setup', '↻', () => void choose(null))}
      {restart && !busy && icon('Restart Hiraia', '↻', () => {
        void reloadAppAsync().catch(() => setError('Please close and reopen Hiraia.'));
      })}
    </>
  );
  const content = (
    <SafeAreaView style={styles.screen}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <ProfileGreeting language={language} paused={adding || busy} />
        {choices.map((p, i) => (
          <Pressable key={p.id} accessibilityRole="button"
            accessibilityLabel={choices.filter(x => x.name.toLocaleLowerCase() === p.name.toLocaleLowerCase()).length > 1
              ? `${p.name}, profile ${i + 1}` : p.name}
            accessibilityState={{ disabled: busy }} disabled={busy}
            onPress={() => void choose(p.id)} style={styles.nameRow}>
            <Text style={styles.nameText}>{p.name}</Text>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel="Guest"
          accessibilityState={{ disabled: busy }} disabled={busy}
          onPress={() => void choose(null)} style={styles.nameRow}>
          <Text style={styles.nameText}>Guest</Text>
        </Pressable>
        <Pressable ref={addButton} accessibilityRole="button" accessibilityLabel="New User"
          accessibilityState={{ disabled: busy }} disabled={busy}
          onPress={() => setAdding(true)} style={styles.icon}>
          <Text style={styles.iconText}>+ New User</Text>
        </Pressable>
        {!adding && feedback()}
      </ScrollView>
      <Modal visible={adding} transparent animationType="fade" onRequestClose={closeForm}>
        <KeyboardAvoidingView style={styles.modal} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.form} accessibilityViewIsModal>
            <TextInput accessibilityLabel="Name" placeholder="Name" placeholderTextColor={card.olive}
              value={name} onChangeText={setName} maxLength={40} autoFocus autoCapitalize="words"
              autoCorrect={false} editable={!busy && !firstChoiceSaved && !restart}
              returnKeyType="done" onSubmitEditing={() => {
                if (cleanFirstName(name) && !busy && !firstChoiceSaved && !restart) void choose(null, name);
              }} style={styles.input} />
            <View style={styles.actions}>
              {icon('Cancel adding profile', '×', closeForm)}
              {icon('Create profile', '✓', () => void choose(null, name),
                busy || !cleanFirstName(name) || firstChoiceSaved || restart)}
            </View>
            {feedback()}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
  // Keep the active card mounted beneath a real native window. This preserves
  // its position while excluding its controls from touch and screen readers.
  return canCancel ? (
    <Modal visible animationType="none" onRequestClose={closePicker}>{content}</Modal>
  ) : content;
}
const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFillObject, backgroundColor: card.board, zIndex: 110 },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20, gap: 12 },
  nameRow: { minHeight: 64, paddingHorizontal: 18, paddingVertical: 16,
    justifyContent: 'center', borderWidth: 3, borderColor: card.ink,
    borderRadius: 11, backgroundColor: card.peach },
  nameText: { fontFamily: fonts.cardBodyBold, fontSize: 20, lineHeight: 28, color: card.ink },
  icon: { alignSelf: 'center', minHeight: 44, minWidth: 64, paddingHorizontal: 12,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2,
    borderColor: card.ink, borderRadius: 11, backgroundColor: card.gold },
  iconText: { fontFamily: fonts.cardBodyBold, fontSize: 26, lineHeight: 32, color: card.ink },
  modal: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.55)' },
  form: { padding: 16, gap: 16, borderWidth: 3, borderColor: card.ink,
    borderRadius: 18, backgroundColor: card.board },
  input: { minHeight: 56, padding: 14, borderWidth: 3, borderColor: card.ink,
    borderRadius: 11, backgroundColor: card.stock, fontFamily: fonts.cardBody,
    fontSize: 20, lineHeight: 28, color: card.ink },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
  error: { fontFamily: fonts.cardBody, fontSize: 17, lineHeight: 24, color: card.stock },
});
