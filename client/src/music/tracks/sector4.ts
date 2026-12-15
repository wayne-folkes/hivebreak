import type { Instrument, Song } from '../song';
import { dangerPulse, padSoft } from './instruments';
import { arpLine, bars, bassLine, padLine, prog } from './util';

// Sector 4: D harmonic minor (the C# leading tone), 152 bpm. The Queen's court: stately and
// martial, the fastest sector yet. A march on the drums (a heavy kick, a snare that rolls into
// every phrase end), a bass that walks in octaves like a procession, a bright harpsichord arpeggio
// running sixteenths over held pads, and a proud fanfare lead. One bar of intro (a drum roll), then
// a 16-bar loop: A (bars 1-8) states the court's theme and lands on A7; B (bars 9-16) climbs
// through the relative major and a diminished turn back to A7, pulling home to D minor.
//
//   bars  1-8   Dm  Bb  Gm  A7  | Dm  Bb  C   A7
//   bars  9-16  Gm  Dm  Bb  F   | Gm  Edim A7 A7
//
// Layers: base = march drums + hats + bass; mid = pads + harpsichord; high = fanfare lead;
// danger = fast pulse bursts, open hats and a snare roll.

/** A plucked harpsichord: a very narrow pulse, almost no sustain. */
const harpsichord: Instrument = { wave: 'pulse12', vol: 0.08, attack: 0.002, decay: 0.11, sustain: 0.08, release: 0.06, cutoff: 5200, detune: 5 };
/** The procession bass: a round square, short. */
const bassMarch: Instrument = { wave: 'square', vol: 0.18, attack: 0.003, decay: 0.1, sustain: 0.55, release: 0.04, cutoff: 900 };
/** The fanfare lead: a bright, slightly chorused square with a quick vibrato. */
const leadFanfare: Instrument = { wave: 'square', vol: 0.11, attack: 0.008, decay: 0.1, sustain: 0.7, release: 0.12, vibrato: { rate: 6, depth: 0.16 }, cutoff: 3800, detune: 5 };

const chords = prog('Dm', 'Bb', 'Gm', 'A7', 'Dm', 'Bb', 'C', 'A7', 'Gm', 'Dm', 'Bb', 'F', 'Gm', 'Edim', 'A7', 'A7');
const phraseEnd = (i: number) => i % 4 === 3;

// Bass: the procession in octaves, with a fifth to lean on; a walking turn at each phrase end.
const bassA = 'R . r . R . r . R . r . f . r .';
const bassTurn = 'R . r . f . r . R r f r s . r .';
const bassPattern = chords.map((_, i) => (phraseEnd(i) ? bassTurn : bassA));

// Drums: a march, kick on the beat with a pickup, snare on two and four; a roll into each phrase
// end, and a longer one at the end of the loop.
const march = 'k! . . k s . . . k! . k . s . . s';
const roll = 'k! . . k s . . . k! . s s s s s s';
const longRoll = 'k! . s s s . s s k! . s s s s s s';
const drums = bars(...chords.map((_, i) => (i === 15 ? longRoll : phraseEnd(i) ? roll : march)));
const hats = '. . h . . . h . . . h . . . h h';

// Harpsichord: running sixteenths through the chord, turning at the top; a climb at phrase ends.
const arpA = '1 3 5 3 4 3 5 3 1 3 5 3 4 5 6 5';
const arpClimb = '1 2 3 4 5 6 7 8 7 6 5 4 3 4 5 6';
const arps = chords.map((_, i) => (phraseEnd(i) ? arpClimb : arpA));

// Danger: anxious bursts of high chord tones, as in the other sectors.
const burst = '4 . 4 4 . 4 . 4 4 . 4 . 4 4 4 .';

export const sector4: Song = {
  id: 'sector4',
  title: "Sector 4: The Queen's Court",
  bpm: 152,
  stepsPerBeat: 4,
  stepsPerBar: 16,
  introSteps: 16,
  loopSteps: 256,
  channels: [
    { name: 'drums', instrument: 'drums', layer: 'base', intro: 'k! . . . k! . . . k! . k! . s s s s', loop: drums, vol: 0.85 },
    { name: 'hats', instrument: 'drums', layer: 'base', intro: '. . . . . . . . . . . . h . h h', loop: hats, vol: 0.45 },
    {
      name: 'bass',
      instrument: bassMarch,
      layer: 'base',
      intro: bassLine([chords[0]], 'R . . . R . . . R . R . R . R .'),
      loop: bassLine(chords, bassPattern),
    },
    { name: 'pad middle', instrument: padSoft, layer: 'mid', loop: padLine(chords, 1, 62), vol: 0.45, pan: -0.3 },
    { name: 'pad top', instrument: padSoft, layer: 'mid', loop: padLine(chords, 2, 62), vol: 0.45, pan: 0.3 },
    { name: 'harpsichord', instrument: harpsichord, layer: 'mid', loop: arpLine(chords, arps, 53), pan: 0.2 },
    {
      name: 'lead',
      instrument: leadFanfare,
      layer: 'high',
      loop: bars(
        // --- A: bars 1-8, the court's theme ---
        // 1 Dm
        'D5 - - - A5 - - - F5 - E5 - D5 - . .',
        // 2 Bb
        'F5 - - - Bb5 - - - D6 - C6 - Bb5 - A5 -',
        // 3 Gm
        'G5 - - - Bb5 - D6 - G6 - - - F6 - D6 -',
        // 4 A7 (the leading tone C#)
        'E6 - - - C#6 - - - A5 - - - . . . .',
        // 5 Dm (the answer, an octave up)
        'D6 - - - A5 - - - F5 - A5 - D6 - F6 -',
        // 6 Bb
        'E6 - D6 - - - Bb5 - F5 - - - Bb5 - D6 -',
        // 7 C
        'C6 - - - E6 - - - G6 - - - E6 - C6 -',
        // 8 A7
        'C#6 - - - - - E6 - A5 - - - . . . .',
        // --- B: bars 9-16, climbing ---
        // 9 Gm
        'Bb5 - D6 - G6 - - - F6 - D6 - Bb5 - - -',
        // 10 Dm
        'A5 - D6 - F6 - - - E6 - D6 - A5 - - -',
        // 11 Bb
        'F6 - - - D6 - - - Bb5 - D6 - F6 - - -',
        // 12 F
        'A6 - - - G6 - F6 - C6 - - - A5 - C6 -',
        // 13 Gm
        'Bb6 - - - G6 - - - D6 - - - G6 - Bb6 -',
        // 14 Edim (down through the diminished chord to the leading tone)
        'Bb6 - - - G6 - - - E6 - - - C#6 - - -',
        // 15 A7
        'E6 - G6 - A6 - - - G6 - E6 - C#6 - A5 -',
        // 16 A7 (the leading tone, held, pulling home to D)
        'C#6 - - - - - - - . . . . . . . .',
      ),
      // Written an octave up for readability; it sounds where the other leads sit.
      transpose: -12,
      pan: -0.1,
    },
    { name: 'danger pulse', instrument: dangerPulse, layer: 'danger', loop: arpLine(chords, burst, 62), pan: 0.4 },
    { name: 'danger hat', instrument: 'drums', layer: 'danger', loop: '. . o . . . o . . . o . . . o .', vol: 0.55 },
    { name: 'danger roll', instrument: 'drums', layer: 'danger', loop: '. . . . . . . . . . . . s s s s', vol: 0.5 },
  ],
};
