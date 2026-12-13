// TEST ISOLÉ — évalue la FIABILITÉ d'une détection d'accords via le micro.
// Toute la logique de détection (capture micro, FFT, reconnaissance
// d'accord) vit désormais dans src/hooks/useChordMicDetector.ts — RÉUTILISÉ
// tel quel par ReproduisAccordExercise.tsx (mode "mon piano"), pour ne
// jamais dupliquer cette logique entre les deux. Ce fichier ne fait plus que
// l'AFFICHAGE : bouton démarrer/arrêter, accord reconnu, notes brutes,
// champ "accord attendu" (juste un repère visuel, aucune comparaison
// automatique).
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { theme } from '../theme';
import { useChordMicDetector } from '../hooks/useChordMicDetector';

export default function ChordDetectionTestScreen() {
  const { isListening, recognizedChord, detectedNotes, errorMessage, startListening, stopListening } =
    useChordMicDetector();
  // Champ optionnel : juste un repère visuel pour comparer "attendu" vs
  // "détecté", AUCUNE comparaison automatique/logique dessus.
  const [expectedChord, setExpectedChord] = useState('');

  const handleToggleListening = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={theme.text.title}>Test détection d'accords (micro)</Text>
      <Text style={theme.text.subtitle}>
        Brique de diagnostic isolée — n'est branchée à rien d'autre dans l'app.
      </Text>

      <TextInput
        style={styles.input}
        placeholder="Accord que tu vas jouer (ex: Ré mineur) — optionnel"
        placeholderTextColor={theme.colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        value={expectedChord}
        onChangeText={setExpectedChord}
      />

      <Pressable
        style={[styles.listenButton, isListening && styles.listenButtonActive]}
        onPress={handleToggleListening}
      >
        <Text style={styles.listenButtonLabel}>
          {isListening ? 'Arrêter l’écoute' : "Démarrer l'écoute"}
        </Text>
      </Pressable>

      {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}

      {isListening && (
        <View style={styles.resultBlock}>
          {expectedChord.trim().length > 0 && (
            <Text style={styles.expectedText}>Attendu : {expectedChord.trim()}</Text>
          )}

          <View style={styles.recognizedChordBlock}>
            <Text style={styles.sectionLabel}>Accord reconnu</Text>
            <Text style={styles.recognizedChordLabel}>
              {recognizedChord?.label ?? '…'}
            </Text>
          </View>

          <Text style={styles.sectionLabel}>Notes détectées (brut)</Text>
          {detectedNotes.length === 0 ? (
            <Text style={theme.text.subtitle}>…</Text>
          ) : (
            <View style={styles.notesRow}>
              {detectedNotes.map((note) => (
                <View key={note} style={styles.noteChip}>
                  <Text style={styles.noteChipLabel}>{note}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  input: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    fontSize: theme.text.size.md,
    color: theme.colors.text,
  },
  listenButton: {
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    paddingVertical: theme.spacing.md,
  },
  listenButtonActive: {
    backgroundColor: theme.colors.danger,
  },
  listenButtonLabel: {
    fontSize: theme.text.size.md,
    fontWeight: theme.text.weight.semibold,
    color: '#FFFFFF',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.text.size.sm,
    fontWeight: theme.text.weight.medium,
  },
  resultBlock: {
    gap: theme.spacing.sm,
  },
  expectedText: {
    fontSize: theme.text.size.md,
    color: theme.colors.textMuted,
  },
  // Bloc mis en avant (fond + rayon), pour bien distinguer l'accord
  // RECONNU (collant, "propre") de la liste de notes brutes en dessous.
  recognizedChordBlock: {
    alignItems: 'center',
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    paddingVertical: theme.spacing.md,
  },
  recognizedChordLabel: {
    fontSize: theme.text.size.xxl,
    fontWeight: theme.text.weight.bold,
    color: theme.colors.text,
  },
  sectionLabel: {
    fontSize: theme.text.size.sm,
    fontWeight: theme.text.weight.semibold,
    color: theme.colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  notesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.xs,
  },
  noteChip: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.exercice,
  },
  noteChipLabel: {
    fontSize: theme.text.size.md,
    fontWeight: theme.text.weight.semibold,
    color: '#FFFFFF',
  },
});
