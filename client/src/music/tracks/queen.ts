import type { Instrument, Song } from '../song';
import { bassSaw, dangerPulse, leadHeavy, padDark, siren, stab } from './instruments';
import { arpLine, bars, bassLine, padLine, prog } from './util';

// The Hive Queen: D harmonic minor like her court, 144 bpm (phase 2 is 152 bpm a semitone up,
// phase 3 is 160 bpm a tone up). Grand and dangerous: a royal march in triplet-tinged sixteenths,
// a harpsichord that runs as in sector 4, and an organ lead. One bar of intro (a timpani roll on
// the toms of the drum kit), then a 16-bar loop.
//
//   bars  1-8   Dm  Dm  Bb  A   | Dm  Gm  Eb  A7
//   bars  9-16  Bb  C   Dm  A   | Gm  Edim A7 A7
//
// Layers: base = drums + hats + bass + stabs; mid = harpsichord; high = organ lead; danger = a fast
// pulse and open hats; phase2 (the mirror court) = shimmering bells and a held dark chord; phase3 =
// a double kick, the siren and the lead doubled an octave down.

/** A reedy organ lead. */
const organ: Instrument = { wave: 'pulse25', vol: 0.1, attack: 0.01, decay: 0.08, sustain: 0.8, release: 0.1, vibrato: { rate: 5.5, depth: 0.12 }, cutoff: 3200, detune: 7 };
/** The court harpsichord, as in sector 4. */
const harpsichord: Instrument = { wave: 'pulse12', vol: 0.07, attack: 0.002, decay: 0.11, sustain: 0.08, release: 0.06, cutoff: 5200, detune: 5 };
/** Glassy bells for the mirror court. */
const bells: Instrument = { wave: 'triangle', vol: 0.09, attack: 0.002, decay: 0.3, sustain: 0.1, release: 0.3, cutoff: 6000 };

const chords = prog('Dm', 'Dm', 'Bb', 'A', 'Dm', 'Gm', 'Eb', 'A7', 'Bb', 'C', 'Dm', 'A', 'Gm', 'Edim', 'A7', 'A7');
const phraseEnd = (i: number) => i % 4 === 3;

// Bass: a processional dotted rhythm in octaves; a climbing turn at phrase ends.
const bassMarch = 'R . . r R . . r R . . r R . r .';
const bassTurn = 'R . . r R . . r R . f . s . r .';
const bassPattern = chords.map((_, i) => (phraseEnd(i) ? bassTurn : bassMarch));

// Drums: a heavy march with a snare roll into each phrase end.
const march = 'k! . . k s . . . k! . . k s . . s';
const roll = 'k! . . k s . . . k! . s s s s s s';
const drums = bars(...chords.map((_, i) => (phraseEnd(i) ? roll : march)));
const hats = '. . h . . . h . . . h . . . h h';

// Stabs on the march's hits, and the harpsichord running through the chord.
const stabA = '1 - . . 3 - . . 1 - . . 3 - . .';
const stabB = '1 - . . 3 - . . 4 - . 3 - . 1 .';
const stabs = chords.map((_, i) => (phraseEnd(i) ? stabB : stabA));
const arpA = '1 3 5 3 4 3 5 3 1 3 5 3 4 5 6 5';
const arpClimb = '1 2 3 4 5 6 7 8 7 6 5 4 3 4 5 6';
const arps = chords.map((_, i) => (phraseEnd(i) ? arpClimb : arpA));

// The organ: the court's theme made grand. Written an octave up; it sounds an octave lower.
const lead = bars(
  // 1 Dm
  'D6 - - - - - A5 - D6 - E6 - F6 - - -',
  // 2 Dm
  'E6 - D6 - C#6 - D6 - A5 - - - - - . .',
  // 3 Bb
  'F6 - - - - - D6 - F6 - G6 - Bb6 - - -',
  // 4 A
  'A6 - G6 - F6 - E6 - C#6 - - - - - . .',
  // 5 Dm
  'D6 - - - F6 - - - A6 - - - F6 - D6 -',
  // 6 Gm
  'Bb5 - D6 - G6 - - - F6 - D6 - Bb5 - - -',
  // 7 Eb
  'G5 - Bb5 - Eb6 - - - D6 - C6 - Bb5 - G5 -',
  // 8 A7
  'C#6 - - - E6 - - - G6 - - - . . . .',
  // 9 Bb
  'F6 - - - D6 - - - Bb5 - - - D6 - F6 -',
  // 10 C
  'G6 - - - E6 - - - C6 - - - E6 - G6 -',
  // 11 Dm
  'A6 - - - F6 - D6 - F6 - A6 - D6 - - -',
  // 12 A
  'C#6 - - - E6 - - - A5 - - - . . . .',
  // 13 Gm
  'Bb5 - D6 - G6 - - - Bb6 - - - G6 - D6 -',
  // 14 Edim
  'Bb6 - - - G6 - - - E6 - - - C#6 - - -',
  // 15 A7
  'E6 - G6 - A6 - - - G6 - E6 - C#6 - A5 -',
  // 16 A7
  'C#6 - - - - - - - . . . . . . . .',
);

export const queen: Song = {
  id: 'queen',
  title: 'The Hive Queen',
  bpm: 144,
  stepsPerBeat: 4,
  stepsPerBar: 16,
  introSteps: 16,
  loopSteps: 256,
  phases: [
    { bpm: 144, transpose: 0 },
    { bpm: 152, transpose: 1 },
    { bpm: 160, transpose: 2 },
  ],
  channels: [
    // base
    { name: 'drums', instrument: 'drums', layer: 'base', intro: 'k! . s s k! . s s k! s s s s s s s', loop: drums, vol: 0.9 },
    { name: 'hats', instrument: 'drums', layer: 'base', loop: hats, vol: 0.45 },
    {
      name: 'bass',
      instrument: bassSaw,
      layer: 'base',
      intro: bassLine([chords[0]], 'R - - - - - - - R - - - R R R R'),
      loop: bassLine(chords, bassPattern),
    },
    { name: 'stabs', instrument: stab, layer: 'base', loop: arpLine(chords, stabs, 55), pan: -0.25 },
    // mid, high
    { name: 'harpsichord', instrument: harpsichord, layer: 'mid', loop: arpLine(chords, arps, 50), pan: 0.3 },
    { name: 'lead', instrument: organ, layer: 'high', loop: lead, transpose: -12, pan: 0.1 },
    // danger
    { name: 'danger pulse', instrument: dangerPulse, layer: 'danger', loop: arpLine(chords, '4 . 4 4 . 4 4 . 4 . 4 4 . 4 4 .', 60), pan: 0.4 },
    { name: 'danger hat', instrument: 'drums', layer: 'danger', loop: '. . o . . . o . . . o . . . o .', vol: 0.55 },
    // phase 2: the mirror court
    { name: 'bells', instrument: bells, layer: 'phase2', loop: arpLine(chords, '5 . . 6 . . 5 . . 4 . . 3 . . .', 56), pan: -0.35 },
    { name: 'dark chord low', instrument: padDark, layer: 'phase2', loop: padLine(chords, 0, 52), vol: 0.9, pan: -0.3 },
    { name: 'dark chord high', instrument: padDark, layer: 'phase2', loop: padLine(chords, 2, 52), vol: 0.9, pan: 0.3 },
    // phase 3: full force
    { name: 'double kick', instrument: 'drums', layer: 'phase3', loop: '. . k . . . k . . . . k . . k .', vol: 0.8 },
    { name: 'siren', instrument: siren, layer: 'phase3', loop: padLine(chords, 1, 74), vol: 0.8 },
    { name: 'lead double', instrument: leadHeavy, layer: 'phase3', loop: lead, transpose: -24, pan: -0.1 },
  ],
};
