// Piano d'AFFICHAGE — montre un accord (touches illuminées), NE joue AUCUN
// son et n'est PAS interactif (pas de Pressable, aucun onPress). À ne pas
// confondre avec InteractivePiano (clavier tactile qui joue un son au tap)
// ni PianoChord (bouton "Écouter", arpège, renversements — bien trop
// interactif pour ce besoin, et sans prop pour masquer son bouton
// "Écouter" ; le modifier pour ce cas précis risquerait de perturber ses
// nombreux autres usages).
//
// Reprend le même principe de dessin de touches que InteractivePiano (do
// central = C4, touches blanches en rangée, noires en position absolue), en
// beaucoup plus simple : pas de son, pas d'état de touche pressée, pas de
// calcul d'intervalle — seulement "quelles touches sont dans l'accord reçu".
import { StyleSheet, Text, View } from 'react-native';
import { Note } from 'tonal';

import { theme } from '../theme';

type ChordDisplayPianoProps = {
  // Notes de l'accord, AVEC octave (ex: ["D4", "F4", "A4"]) — c'est à
  // l'appelant de les fournir déjà en position ascendante, même convention
  // que PianoChord ("notes: string[]", octave incluse, voir son
  // commentaire).
  notes: string[];
};

const OCTAVES = 2;
const BASE_OCTAVE = 4;
const KEYBOARD_HEIGHT = 90;
const WHITE_KEY_WIDTH = 32;
const BLACK_KEY_WIDTH = WHITE_KEY_WIDTH * 0.6;
const BLACK_KEY_HEIGHT = KEYBOARD_HEIGHT * 0.6;
const KEY_NAME_FONT_SIZE = 9;

const WHITE_NOTES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

// Même motif que InteractivePiano/PianoChord : pas de touche noire entre
// E-F ni entre B-C.
const BLACK_KEY_PATTERN: { note: string; afterWhiteIndex: number }[] = [
  { note: 'C#', afterWhiteIndex: 0 },
  { note: 'D#', afterWhiteIndex: 1 },
  { note: 'F#', afterWhiteIndex: 3 },
  { note: 'G#', afterWhiteIndex: 4 },
  { note: 'A#', afterWhiteIndex: 5 },
];

export function ChordDisplayPiano({ notes }: ChordDisplayPianoProps) {
  // Comparaison par MIDI (hauteur + octave exactes, enharmonique-safe —
  // même technique que PianoChord/highlightedMidiSet) : une touche ne
  // s'illumine que si elle correspond EXACTEMENT à une des notes reçues,
  // pas juste à la même classe de hauteur sur une autre octave.
  const highlightedMidiSet = new Set(
    notes.map((note) => Note.midi(note)).filter((midi): midi is number => midi !== null),
  );

  const whiteKeys = Array.from({ length: OCTAVES }, (_, octaveIndex) =>
    WHITE_NOTES.map((note, indexInOctave) => ({
      note,
      octave: BASE_OCTAVE + octaveIndex,
      keyIndex: octaveIndex * WHITE_NOTES.length + indexInOctave,
    })),
  ).flat();

  const blackKeys = Array.from({ length: OCTAVES }, (_, octaveIndex) =>
    BLACK_KEY_PATTERN.map(({ note, afterWhiteIndex }) => ({
      note,
      octave: BASE_OCTAVE + octaveIndex,
      afterWhiteIndex: octaveIndex * WHITE_NOTES.length + afterWhiteIndex,
    })),
  ).flat();

  return (
    <View style={[styles.keyboard, { width: WHITE_KEY_WIDTH * WHITE_NOTES.length * OCTAVES }]}>
      {whiteKeys.map(({ note, octave, keyIndex }) => {
        const noteWithOctave = `${note}${octave}`;
        const highlighted = highlightedMidiSet.has(Note.midi(noteWithOctave) ?? -1);
        return (
          <View
            key={`white-${keyIndex}`}
            style={[styles.whiteKey, { width: WHITE_KEY_WIDTH }, highlighted && styles.whiteKeyHighlighted]}
          >
            <Text style={styles.whiteKeyName}>{note}</Text>
          </View>
        );
      })}

      {blackKeys.map(({ note, octave, afterWhiteIndex }) => {
        const noteWithOctave = `${note}${octave}`;
        const highlighted = highlightedMidiSet.has(Note.midi(noteWithOctave) ?? -1);
        const left = (afterWhiteIndex + 1) * WHITE_KEY_WIDTH - BLACK_KEY_WIDTH / 2;

        return (
          <View
            key={`black-${afterWhiteIndex}`}
            style={[
              styles.blackKey,
              { left, width: BLACK_KEY_WIDTH, height: BLACK_KEY_HEIGHT },
              highlighted && styles.blackKeyHighlighted,
            ]}
          >
            <Text style={styles.blackKeyName}>{note}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  keyboard: {
    height: KEYBOARD_HEIGHT,
    flexDirection: 'row',
  },
  whiteKey: {
    height: KEYBOARD_HEIGHT,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: theme.spacing.xs,
    zIndex: 1,
  },
  blackKey: {
    position: 'absolute',
    top: 0,
    backgroundColor: '#000000',
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: theme.spacing.xs,
    zIndex: 2,
  },
  // Couleur de surbrillance DÉLIBÉRÉMENT différente de celle
  // d'InteractivePiano (theme.colors.primary) — voir le commentaire en tête
  // de fichier : "exercice" (teal) identifie toujours la CIBLE affichée,
  // jamais une saisie de l'utilisateur, pour qu'un même écran montrant les
  // deux pianos à la fois (mode "piano de l'app") ne les confonde jamais.
  whiteKeyHighlighted: {
    backgroundColor: theme.colors.exercice,
  },
  blackKeyHighlighted: {
    backgroundColor: theme.colors.exercice,
  },
  whiteKeyName: {
    fontSize: KEY_NAME_FONT_SIZE,
    fontWeight: theme.text.weight.medium,
    color: theme.colors.text,
  },
  blackKeyName: {
    fontSize: KEY_NAME_FONT_SIZE,
    fontWeight: theme.text.weight.medium,
    color: '#FFFFFF',
  },
});
