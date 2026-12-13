// Hook RÉUTILISABLE — extrait de ChordDetectionTestScreen.tsx (l'écran de
// test isolé où cette détection a été mise au point et validée) pour être
// partagé avec ReproduisAccordExercise.tsx (mode "mon piano") SANS dupliquer
// la logique. Capture le micro (AudioRecorder), route le signal dans un
// AnalyserNode (FFT) via un RecorderAdapterNode, et reconnaît un accord
// (triade majeur/mineur/diminué, ou 7e majeure) de façon "collante" —
// indépendant de l'octave, ne change que sur un accord confirmé stable sur
// plusieurs sondes, ne s'efface jamais tout seul.
//
// GRAPHE : AudioRecorder → RecorderAdapterNode → AnalyserNode → GainNode
// (gain=0, SILENCIEUX) → audioContext.destination.
//
// audioContext.resume() EST OBLIGATOIRE : un AudioContext démarre "suspended"
// (standard Web Audio) — sans resume(), le moteur de rendu ne tourne pas du
// tout.
//
// LE GAIN SILENCIEUX EST AUSSI OBLIGATOIRE : le moteur de rendu natif est un
// graphe PULL, entraîné depuis audioContext.destination — un nœud qui n'est
// PAS connecté, même indirectement, à destination n'est JAMAIS traité, quel
// que soit l'état du contexte. Le gain à 0 fait "tourner" le graphe (donc
// traiter l'AnalyserNode) SANS rendre le micro audible dans les
// haut-parleurs (pas de retour/larsen).
//
// PERMISSION MICRO : AudioManager.requestRecordingPermissions() (appel JS)
// déclenche le prompt OS. Aucun changement natif nécessaire — le plugin
// Expo "expo-audio" (déjà dans app.json → plugins) déclare déjà
// NSMicrophoneUsageDescription (iOS) et RECORD_AUDIO (Android, aussi déclaré
// directement dans app.json).
//
// ALGO DE RECONNAISSANCE : les pics du spectre sont réduits à leurs 12
// CLASSES DE HAUTEUR (do..si), en ne gardant que la plus forte occurrence de
// chaque classe (un pic à l'octave d'une note déjà jouée n'ajoute donc pas
// une classe séparée). Seules les classes à moins de
// RELATIVE_MAGNITUDE_WINDOW_DB de la plus forte du moment sont retenues.
// Cet ensemble réduit passe par findTriadQuality (PAS Chord.detect : fragile
// sur les triades DIMINUÉES dès qu'une note supplémentaire s'ajoute — un cas
// réaliste et fréquent avec un micro, vérifié empiriquement) puis, en
// premier (voir recognizeChord), par findMajorSeventhChord — un détecteur
// SÉPARÉ (Chord.detect, mais contraint à EXACTEMENT 4 classes) : Mi-Sol-Si
// (tierce/quinte/7e de Do maj7) forment TOUJOURS une vraie triade mineure,
// un fait structurel de tout accord maj7, donc findTriadQuality seul se
// ferait systématiquement détourner dès qu'une vraie 7e est jouée.
import { useEffect, useRef, useState } from 'react';
import { Chord, Midi, Note } from 'tonal';
import {
  AudioContext,
  AudioManager,
  AudioRecorder,
  type AnalyserNode,
  type GainNode,
  type RecorderAdapterNode,
} from 'react-native-audio-api';

// Taille de FFT — 8192 échantillons, un compromis entre résolution en
// fréquence (~5,4Hz/bin à 44100Hz, suffisant pour distinguer 2 notes de
// piano voisines même dans le grave) et fréquence de rafraîchissement
// (~186ms/trame) pour une reconnaissance encore réactive.
const FFT_SIZE = 8192;

// En-dessous de ce niveau (dB), un pic est considéré comme du bruit de fond,
// pas une vraie note jouée.
const MIN_DECIBELS_THRESHOLD = -70;

// Plage de fréquences utile pour un piano (~La0 à ~Si6).
const MIN_FREQUENCY_HZ = 55;
const MAX_FREQUENCY_HZ = 2000;

// Nombre maximum de notes brutes exposées par sonde (voir detectedNotes).
const MAX_NOTES_DISPLAYED = 6;

// Intervalle de rafraîchissement — proche de la durée d'une trame FFT
// (~186ms) : interroger plus souvent ne donnerait pas plus d'information.
const POLL_INTERVAL_MS = 180;

// Les 12 classes de hauteur, indexées comme Note.chroma (0 = Do).
const CHROMA_PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Une classe de hauteur n'est retenue que si elle est à moins de cet écart
// (dB) de la classe la plus forte du moment — les notes RÉELLEMENT jouées
// ensemble sont généralement d'un volume proche ; les harmoniques
// parasites, elles, sont souvent plus faibles.
const RELATIVE_MAGNITUDE_WINDOW_DB = 15;

// Nombre de sondes CONSÉCUTIVES où le même nouvel accord doit ressortir
// avant d'être accepté — anti-scintillement contre un pic isolé/une
// transition entre 2 accords. C'EST cette valeur qui rend recognizedChord
// déjà "stable" pour l'appelant : aucune 2e vérification de stabilité n'est
// nécessaire côté consommateur du hook.
const CHORD_STABILITY_POLLS = 2;

const FRENCH_TONIC_LETTERS: Record<string, string> = {
  C: 'Do',
  D: 'Ré',
  E: 'Mi',
  F: 'Fa',
  G: 'Sol',
  A: 'La',
  B: 'Si',
};

const FRENCH_QUALITY_LABEL: Record<string, string> = {
  Major: 'majeur',
  Minor: 'mineur',
  Diminished: 'diminué',
  Augmented: 'augmenté',
  Unknown: '?',
};

function frenchTonicLabel(tonic: string): string {
  const { letter, acc } = Note.get(tonic);
  const accidentals = [...acc].map((char) => (char === '#' ? '♯' : '♭')).join('');
  return `${FRENCH_TONIC_LETTERS[letter] ?? letter}${accidentals}`;
}

function formatChordLabelFrench(tonic: string, quality: string): string {
  return `${frenchTonicLabel(tonic)} ${FRENCH_QUALITY_LABEL[quality] ?? quality}`;
}

// Réduit le spectre en dB à un score par CLASSE DE HAUTEUR (0=Do..11=Si).
function buildChromaProfile(magnitudesDb: Float32Array, sampleRate: number, fftSize: number): Float32Array {
  const profile = new Float32Array(CHROMA_PITCH_CLASSES.length).fill(-Infinity);
  const hzPerBin = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(MIN_FREQUENCY_HZ / hzPerBin));
  const maxBin = Math.min(magnitudesDb.length - 2, Math.ceil(MAX_FREQUENCY_HZ / hzPerBin));

  for (let bin = minBin; bin <= maxBin; bin++) {
    const magnitude = magnitudesDb[bin];
    if (magnitude < MIN_DECIBELS_THRESHOLD) continue;
    if (!(magnitude > magnitudesDb[bin - 1] && magnitude > magnitudesDb[bin + 1])) continue;

    const frequency = bin * hzPerBin;
    const chromaIndex = ((Math.round(Midi.freqToMidi(frequency)) % 12) + 12) % 12;
    if (magnitude > profile[chromaIndex]) {
      profile[chromaIndex] = magnitude;
    }
  }

  return profile;
}

function selectPresentChromaClasses(profile: Float32Array): number[] {
  let maxMagnitude = -Infinity;
  for (let i = 0; i < profile.length; i++) {
    if (profile[i] > maxMagnitude) maxMagnitude = profile[i];
  }
  if (maxMagnitude === -Infinity) return [];

  const present: number[] = [];
  for (let i = 0; i < profile.length; i++) {
    if (profile[i] >= maxMagnitude - RELATIVE_MAGNITUDE_WINDOW_DB) {
      present.push(i);
    }
  }
  return present;
}

export type TriadQuality = 'Major' | 'Minor' | 'Diminished' | 'Augmented';
// Qualité "de base" d'un accord reconnu — MajorSeventh en plus des 4
// qualités de triade : voir RecognizedChord/qualitiesMatchBase pour la
// règle "un maj7 a la même qualité de base qu'un majeur".
export type RecognizedChordQuality = TriadQuality | 'MajorSeventh';

// Résultat STRUCTURÉ (pas juste un libellé texte) : permet à un consommateur
// (ex: ReproduisAccordExercise) de comparer sur les DONNÉES (fondamentale +
// qualité), jamais sur le texte affiché — string-matcher deux libellés FR
// serait fragile (formats/espacements) et ne permettrait pas la règle
// "maj7 satisfait majeur" proprement.
export type RecognizedChord = {
  rootChroma: number;
  quality: RecognizedChordQuality;
  label: string;
};

function findTriadQuality(
  presentChromaClasses: number[],
  profile: Float32Array,
): { rootChroma: number; quality: TriadQuality } | null {
  const present = new Set(presentChromaClasses);
  const rootsByLoudness = [...presentChromaClasses].sort((a, b) => profile[b] - profile[a]);

  // Passe 1 — diminué/majeur/mineur, jamais augmenté ici (voir le
  // commentaire en haut de fichier : l'augmenté n'est accepté qu'en tout
  // dernier recours, jamais prioritaire face à une autre lecture valide).
  for (const root of rootsByLoudness) {
    const hasMinorThird = present.has((root + 3) % 12);
    const hasMajorThird = present.has((root + 4) % 12);
    const hasDiminishedFifth = present.has((root + 6) % 12);
    const hasPerfectFifth = present.has((root + 7) % 12);

    if (hasMinorThird && hasDiminishedFifth) return { rootChroma: root, quality: 'Diminished' };
    if (hasMajorThird && hasPerfectFifth) return { rootChroma: root, quality: 'Major' };
    if (hasMinorThird && hasPerfectFifth) return { rootChroma: root, quality: 'Minor' };
  }

  // Passe 2 — augmenté, dernier recours seulement.
  for (const root of rootsByLoudness) {
    const hasMajorThird = present.has((root + 4) % 12);
    const hasAugmentedFifth = present.has((root + 8) % 12);
    if (hasMajorThird && hasAugmentedFifth) return { rootChroma: root, quality: 'Augmented' };
  }

  return null;
}

// Détecteur DÉDIÉ à la 7e majeure — n'essaie QUE si EXACTEMENT 4 classes
// sont retenues (pas un "top 4 par volume" forcé, voir le commentaire en
// haut de fichier). chord.tonic reste fiable même en notation slash (basse
// différente de la fondamentale).
function findMajorSeventhChord(presentChromaClasses: number[]): { rootChroma: number } | null {
  if (presentChromaClasses.length !== 4) return null;

  const noteNames = presentChromaClasses.map((chroma) => CHROMA_PITCH_CLASSES[chroma]);
  const candidates = Chord.detect(noteNames);
  const majorSeventhCandidate = candidates
    .map((symbol) => Chord.get(symbol))
    .find((chord) => chord.type === 'major seventh' && chord.tonic !== null);

  if (!majorSeventhCandidate || majorSeventhCandidate.tonic === null) return null;
  return { rootChroma: Note.chroma(majorSeventhCandidate.tonic) };
}

// Reconnaît un accord structuré à partir d'un ensemble de classes de
// hauteur. Moins de 2 classes : pas assez pour nommer un accord.
function recognizeChord(presentChromaClasses: number[], profile: Float32Array): RecognizedChord | null {
  if (presentChromaClasses.length < 2) return null;

  // 7e majeure d'abord, TOUJOURS avant findTriadQuality — sinon la
  // sous-triade cachée (ex: Mi mineur dans Do maj7) serait trouvée avant
  // même d'arriver ici.
  const majorSeventh = findMajorSeventhChord(presentChromaClasses);
  if (majorSeventh !== null) {
    const tonic = CHROMA_PITCH_CLASSES[majorSeventh.rootChroma];
    return {
      rootChroma: majorSeventh.rootChroma,
      quality: 'MajorSeventh',
      label: `${frenchTonicLabel(tonic)} majeur 7`,
    };
  }

  const found = findTriadQuality(presentChromaClasses, profile);
  if (found === null) return null;

  const tonic = CHROMA_PITCH_CLASSES[found.rootChroma];
  return {
    rootChroma: found.rootChroma,
    quality: found.quality,
    label: formatChordLabelFrench(tonic, found.quality),
  };
}

// Extraction NAÏVE des notes brutes détectées (avec octave) — diagnostic
// uniquement, pour l'affichage "notes détectées" de l'écran de test.
function extractDetectedNotes(magnitudesDb: Float32Array, sampleRate: number, fftSize: number): string[] {
  const hzPerBin = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(MIN_FREQUENCY_HZ / hzPerBin));
  const maxBin = Math.min(magnitudesDb.length - 2, Math.ceil(MAX_FREQUENCY_HZ / hzPerBin));

  const peaks: { frequency: number; magnitude: number }[] = [];
  for (let bin = minBin; bin <= maxBin; bin++) {
    const magnitude = magnitudesDb[bin];
    if (magnitude < MIN_DECIBELS_THRESHOLD) continue;
    if (magnitude > magnitudesDb[bin - 1] && magnitude > magnitudesDb[bin + 1]) {
      peaks.push({ frequency: bin * hzPerBin, magnitude });
    }
  }

  peaks.sort((a, b) => b.magnitude - a.magnitude);
  const loudestPeaks = peaks.slice(0, MAX_NOTES_DISPLAYED);

  const midiNumbers = Array.from(
    new Set(loudestPeaks.map((peak) => Math.round(Midi.freqToMidi(peak.frequency)))),
  );
  midiNumbers.sort((a, b) => a - b);

  return midiNumbers.map((midi) => Midi.midiToNoteName(midi, { sharps: true }));
}

export type ChordMicDetector = {
  isListening: boolean;
  recognizedChord: RecognizedChord | null;
  detectedNotes: string[];
  errorMessage: string | null;
  startListening: () => void;
  stopListening: () => void;
};

// Gère une session micro complète (démarrage, sonde en continu, arrêt
// propre) et reconnaît un accord "collant" — voir le commentaire en haut de
// fichier pour l'algo complet. Le nettoyage au démontage est intégré ici
// (useEffect ci-dessous) : tout consommateur du hook obtient un arrêt
// propre du micro gratuitement, sans rien avoir à gérer lui-même.
export function useChordMicDetector(): ChordMicDetector {
  const [isListening, setIsListening] = useState(false);
  const [detectedNotes, setDetectedNotes] = useState<string[]>([]);
  const [recognizedChord, setRecognizedChord] = useState<RecognizedChord | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recorderAdapterRef = useRef<RecorderAdapterNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const magnitudesBufferRef = useRef<Float32Array | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Source de vérité de l'accord "collant", lue/écrite DANS la boucle de
  // sonde (setInterval) — un state y serait figé par la fermeture créée au
  // démarrage de l'écoute ; recognizedChord (state) n'est mis à jour qu'EN
  // PLUS, pour déclencher le re-rendu.
  const recognizedChordRef = useRef<RecognizedChord | null>(null);
  const pendingChordRef = useRef<{ label: string; count: number } | null>(null);

  const stopListening = () => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    recorderRef.current?.clearOnAudioReady();
    recorderRef.current?.disconnect();
    recorderRef.current?.stop().catch(() => {
      // Rien à faire de plus ici : on quitte de toute façon l'écoute côté
      // UI ; une erreur d'arrêt ne doit pas bloquer le reste.
    });
    recorderRef.current = null;
    analyserRef.current = null;
    recorderAdapterRef.current = null;
    silentGainRef.current = null;
    magnitudesBufferRef.current = null;
    audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    recognizedChordRef.current = null;
    pendingChordRef.current = null;
    setIsListening(false);
    setDetectedNotes([]);
    setRecognizedChord(null);
  };

  // Coupe proprement si le composant appelant est démonté pendant que
  // l'écoute tourne — sans ça, le micro resterait ouvert en arrière-plan.
  useEffect(() => {
    return () => {
      stopListening();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startListening = async () => {
    setErrorMessage(null);

    try {
      const permission = await AudioManager.requestRecordingPermissions();
      if (permission !== 'Granted') {
        setErrorMessage('Permission micro refusée — active-la dans les réglages du téléphone.');
        return;
      }

      const audioContext = new AudioContext();
      const recorder = new AudioRecorder();
      const recorderAdapter = audioContext.createRecorderAdapter();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.minDecibels = MIN_DECIBELS_THRESHOLD - 10;
      const silentGain = audioContext.createGain();
      silentGain.gain.value = 0;

      // Micro → adaptateur → analyseur → gain SILENCIEUX → destination —
      // voir le commentaire en haut de fichier (obligatoire pour que le
      // graphe soit réellement traité, sans rendre le micro audible).
      recorder.connect(recorderAdapter);
      recorderAdapter.connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(audioContext.destination);

      try {
        await audioContext.resume();
      } catch (error) {
        setErrorMessage(
          `Échec de la reprise du contexte audio : ${error instanceof Error ? error.message : String(error)}`,
        );
        audioContext.close().catch(() => {});
        return;
      }

      const startResult = await recorder.start();
      if (startResult.status === 'error') {
        setErrorMessage(`Échec du démarrage du micro : ${startResult.message}`);
        audioContext.close().catch(() => {});
        return;
      }

      audioContextRef.current = audioContext;
      recorderRef.current = recorder;
      recorderAdapterRef.current = recorderAdapter;
      analyserRef.current = analyser;
      silentGainRef.current = silentGain;
      magnitudesBufferRef.current = new Float32Array(analyser.frequencyBinCount);

      pollIntervalRef.current = setInterval(() => {
        const currentAnalyser = analyserRef.current;
        const buffer = magnitudesBufferRef.current;
        if (!currentAnalyser || !buffer) return;

        currentAnalyser.getFloatFrequencyData(buffer);

        setDetectedNotes(extractDetectedNotes(buffer, audioContext.sampleRate, FFT_SIZE));

        const profile = buildChromaProfile(buffer, audioContext.sampleRate, FFT_SIZE);
        const presentChromaClasses = selectPresentChromaClasses(profile);
        const recognized = recognizeChord(presentChromaClasses, profile);

        if (recognized !== null && recognized.label !== recognizedChordRef.current?.label) {
          if (pendingChordRef.current?.label === recognized.label) {
            pendingChordRef.current.count += 1;
          } else {
            pendingChordRef.current = { label: recognized.label, count: 1 };
          }

          if (pendingChordRef.current.count >= CHORD_STABILITY_POLLS) {
            recognizedChordRef.current = recognized;
            pendingChordRef.current = null;
            setRecognizedChord(recognized);
          }
        }
        // recognized === null (rien d'assez net ce cycle) OU déjà affiché :
        // on NE TOUCHE PAS à recognizedChord — il reste affiché tel quel
        // ("collant" tant qu'un AUTRE accord stable n'est pas détecté).
      }, POLL_INTERVAL_MS);

      setIsListening(true);
    } catch (error) {
      setErrorMessage(`Erreur inattendue : ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return {
    isListening,
    recognizedChord,
    detectedNotes,
    errorMessage,
    startListening: () => {
      startListening().catch((error) => {
        setErrorMessage(`Erreur inattendue : ${error instanceof Error ? error.message : String(error)}`);
      });
    },
    stopListening,
  };
}
