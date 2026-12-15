import type { StorageLike } from './records';
import type { PowerUpKind, RunEvent, SpecialId } from './types';

// Sound effects, synthesized live with the Web Audio API from oscillators and noise. There are no
// sound files: it costs nothing to download and suits the retro look.
//
// Browsers only allow audio after the player has touched the page, so nothing plays until
// unlock() is called on the first key press, click or tap.

export const SETTINGS_KEY = 'hivebreak.settings.v1';

export interface SoundSettings {
  enabled: boolean;
  /** 0 to 1, from the settings slider. */
  volume: number;
}

export const DEFAULT_SOUND_SETTINGS: SoundSettings = { enabled: true, volume: 0.75 };

/** The music's own switch and volume, saved under SETTINGS_KEY beside the sound settings. */
export interface MusicSettings {
  enabled: boolean;
  /** 0 to 1, from the music slider. */
  volume: number;
}

export const DEFAULT_MUSIC_SETTINGS: MusicSettings = { enabled: true, volume: 0.6 };

/** Loudest the master output goes; the volume setting scales within this. */
const MAX_LEVEL = 0.8;
/** Most voices of one cue that may sound at once, so a crowd of kills doesn't clip. */
export const MAX_VOICES = 4;
/** Shortest gap (seconds) between two player shots that both make a sound. */
export const PLAYER_FIRE_GAP = 0.04;
/** Seconds for a note to rise to full level. */
const ATTACK_TIME = 0.008;
/** Pitch (Hz) of a combo x1 kill. */
const KILL_BASE_HZ = 200;
/** Pitch (Hz) of a single player shot. */
const PLAYER_SHOT_HZ = 1320;
/** Highest combo multiplier. */
const MAX_COMBO = 8;

const clamp = (v: number, lo: number, hi: number) => (Number.isNaN(v) ? lo : Math.min(hi, Math.max(lo, v)));

/**
 * The pitch (Hz) of a kill's crunch. It climbs a whole tone for each combo step, so a chain
 * sounds like it's climbing. Divers ring a little brighter.
 */
export function killPitch(combo: number, diver = false): number {
  const steps = clamp(Math.round(combo), 1, MAX_COMBO) - 1;
  return KILL_BASE_HZ * 2 ** ((steps * 2) / 12) * (diver ? 1.25 : 1);
}

/** The pitch (Hz) of a player's shot: a semitone lower for each extra shot in the volley. */
export function playerFirePitch(shots: number): number {
  const extra = Math.max(0, Math.round(shots) - 1);
  return PLAYER_SHOT_HZ * 2 ** (-extra / 12);
}

/** The pitch (Hz) each kind of power-up's pickup arpeggio starts on, so the four sound apart. */
const PICKUP_HZ: Record<PowerUpKind, number> = { spread: 523, laser: 659, slow: 392, helper: 784 };

/** The pitch (Hz) a power-up pickup's arpeggio starts on. */
export function pickupPitch(kind: PowerUpKind): number {
  return PICKUP_HZ[kind];
}

/**
 * Seconds for a note to fade in. Short notes ease in over a quarter of their length, so they
 * never start with a click.
 */
export function attackTime(dur: number): number {
  return Math.min(ATTACK_TIME, dur / 4);
}

/** How long a cue sounds, in seconds, from its first note to its last. */
export function soundLength(parts: readonly Part[]): number {
  return parts.reduce((end, part) => Math.max(end, (part.delay ?? 0) + part.dur), 0);
}

/**
 * Whether another voice of a cue may start at `now`. `ends` are when the voices already playing
 * finish (seconds). Finished voices are dropped. Returns the live voices with the new one added,
 * or null when the cue is already at MAX_VOICES. The list passed in is not changed.
 */
export function admitVoice(ends: readonly number[], now: number, length: number): number[] | null {
  const live = ends.filter((end) => end > now);
  if (live.length >= MAX_VOICES) return null;
  return [...live, now + length];
}

/** Whether a sound may play, given when the last one of its cue did and the gap it needs (seconds). */
export function cueReady(lastAt: number, now: number, gap: number): boolean {
  return now - lastAt >= gap;
}

/** Whether a player's shot may sound, given when the last one did (seconds). */
export function playerFireReady(lastAt: number, now: number): boolean {
  return cueReady(lastAt, now, PLAYER_FIRE_GAP);
}

/**
 * What a sound is filed under for its voice limit and rate limit. It is an event type, except that
 * a mine burst against a bunker is a cue of its own (see cueOf).
 */
export type Cue = RunEvent['type'] | 'mineBurst:bunker';

/** Shortest gap (seconds) between two sounds of a frequent cue; a sound inside the gap is dropped. */
export const CUE_GAP: Partial<Record<Cue, number>> = {
  bunkerHit: 0.08,
  bossBeam: 0.25,
  chainSpark: 0.05,
  wellConsumed: 0.06,
  mineSpawned: 0.15,
  mendPulse: 0.3,
  'mineBurst:bunker': 0.1,
};

/** The cue an event sounds as: its type, or 'mineBurst:bunker' for a mine burst against a bunker. */
export function cueOf(event: RunEvent): Cue {
  return event.type === 'mineBurst' && event.cause === 'bunker' ? 'mineBurst:bunker' : event.type;
}

/** One note or noise burst in a cue. Times are seconds, relative to the cue's start. */
export type Part =
  | { kind: 'tone'; freq: number; to?: number; dur: number; wave: OscillatorType; vol: number; delay?: number }
  | {
      kind: 'noise';
      from: number;
      to: number;
      dur: number;
      filter: BiquadFilterType;
      q: number;
      vol: number;
      delay?: number;
    };

function tone(freq: number, dur: number, wave: OscillatorType, vol: number, to?: number, delay = 0): Part {
  return { kind: 'tone', freq, to, dur, wave, vol, delay };
}

/** A run of notes, each one `step` long; the last one is held for `hold` steps. */
function arpeggio(notes: readonly number[], step: number, wave: OscillatorType, vol: number, hold = 1): Part[] {
  return notes.map(
    (freq, i): Part => tone(freq, i === notes.length - 1 ? step * hold : step, wave, vol, undefined, i * step),
  );
}

/** The notes and bursts that make up one game event's sound. */
export function partsFor(event: RunEvent): Part[] {
  switch (event.type) {
    case 'waveStart':
      return arpeggio([523, 659, 784], 0.09, 'square', 0.12, 2);
    case 'chainSpark':
      // A crackly zap: a short high burst that drops quickly. It's frequent, so it stays quiet.
      return [
        { kind: 'noise', from: 5000, to: 1500, dur: 0.05, filter: 'bandpass', q: 2, vol: 0.05 },
        tone(2400, 0.05, 'square', 0.04, 1000),
      ];
    case 'wellConsumed':
      // A soft thup that falls in pitch, as the shot drops into the well.
      return [
        tone(320, 0.09, 'sine', 0.07, 110),
        { kind: 'noise', from: 500, to: 120, dur: 0.05, filter: 'lowpass', q: 0.7, vol: 0.03 },
      ];
    case 'playerFired': {
      // Quiet, since it repeats a lot.
      const pitch = playerFirePitch(event.shots);
      return [tone(pitch, 0.06, 'square', 0.05, pitch * 0.75)];
    }
    case 'alienFired':
      return [tone(420, 0.18, 'triangle', 0.1, 180)];
    case 'alienHit':
      // Two inharmonic partials give the tick its metal ring.
      return [tone(2100, 0.04, 'square', 0.07, 1900), tone(3150, 0.03, 'square', 0.04)];
    case 'alienKilled': {
      const pitch = killPitch(event.combo, event.kind === 'diver');
      return [
        { kind: 'noise', from: pitch * 6, to: pitch * 1.2, dur: 0.2, filter: 'bandpass', q: 1.2, vol: 0.3 },
        tone(pitch, 0.12, 'square', 0.12, pitch * 0.5),
      ];
    }
    case 'diveStart':
      return [tone(1400, 0.5, 'sine', 0.14, 300)];
    case 'comboBroken':
      return arpeggio([523, 392], 0.08, 'square', 0.12, 1.75);
    case 'shieldHit':
      return [tone(1200, 0.22, 'triangle', 0.12, 2400), tone(2400, 0.18, 'triangle', 0.06, 3200, 0.05)];
    case 'playerHit':
      return [
        { kind: 'noise', from: 1400, to: 90, dur: 0.6, filter: 'lowpass', q: 0.7, vol: 0.6 },
        tone(120, 0.45, 'sine', 0.5, 40),
      ];
    case 'waveClear':
      return arpeggio([659, 784, 988, 1319], 0.07, 'square', 0.12, 3);
    case 'upgradePicked':
      return [tone(1319, 0.3, 'triangle', 0.14), tone(1976, 0.28, 'triangle', 0.08, undefined, 0.05)];
    case 'sectorStart':
      // The wave-start arpeggio in a deeper minor key, with a low drone under it.
      return [...arpeggio([262, 311, 392], 0.12, 'square', 0.12, 2), tone(131, 0.6, 'sine', 0.15)];
    case 'bunkerHit':
      // A small gritty crumble. It's frequent, so it stays quiet.
      return [
        { kind: 'noise', from: 2200, to: 500, dur: 0.12, filter: 'bandpass', q: 3, vol: 0.08 },
        tone(180, 0.08, 'square', 0.03, 90),
      ];
    case 'alienSplit':
      // A wet pop that splits into two blips.
      return [
        { kind: 'noise', from: 600, to: 150, dur: 0.05, filter: 'lowpass', q: 1, vol: 0.1 },
        tone(260, 0.07, 'sine', 0.12, 620),
        tone(1320, 0.06, 'square', 0.05, 990, 0.07),
        tone(1760, 0.06, 'square', 0.05, 1320, 0.07),
      ];
    case 'formationSplit':
      // A rising two-tone.
      return arpeggio([440, 660], 0.07, 'square', 0.08, 1);
    case 'formationRegroup':
      // The falling counterpart of the split.
      return arpeggio([660, 440], 0.07, 'square', 0.08, 1);
    case 'bossBeam':
      if (event.state === 'warn') {
        // A charge whine that climbs for about a second.
        return [tone(180, 1, 'sawtooth', 0.05, 900)];
      }
      // A harsh buzzing zap.
      return [
        tone(900, 0.25, 'square', 0.08, 120),
        { kind: 'noise', from: 3000, to: 300, dur: 0.25, filter: 'bandpass', q: 2, vol: 0.1 },
      ];
    case 'won':
      return arpeggio([523, 659, 784, 1047], 0.12, 'square', 0.14, 3.3);
    case 'lost':
      return arpeggio([392, 349, 311, 262], 0.3, 'triangle', 0.16, 2);
    // Sector 3.
    case 'alienWarped':
      // A quick sci-fi blink: the pitch sweeps up fast, with a shimmer of noise over it.
      return [
        tone(500, 0.12, 'square', 0.07, 2000),
        { kind: 'noise', from: 2000, to: 6000, dur: 0.12, filter: 'bandpass', q: 2, vol: 0.05 },
      ];
    case 'mendPulse':
      // A soft, warm chime that rises, as a heal. It's quiet, since menders pulse often.
      return arpeggio([440, 587], 0.1, 'sine', 0.07, 2);
    case 'mineSpawned':
      // A very quiet low blip. Mines arrive often, so it hardly sounds.
      return [tone(220, 0.05, 'sine', 0.02, 160)];
    case 'mineBurst':
      if (event.cause === 'shot') {
        // A punchy explosion: a bit bigger than an alien's kill.
        return [
          { kind: 'noise', from: 1800, to: 60, dur: 0.3, filter: 'lowpass', q: 0.7, vol: 0.36 },
          tone(160, 0.22, 'triangle', 0.16, 40),
        ];
      }
      if (event.cause === 'bunker') {
        // A short crunchy thud, as the mine breaks on a bunker.
        return [
          { kind: 'noise', from: 1400, to: 300, dur: 0.1, filter: 'bandpass', q: 2.5, vol: 0.12 },
          tone(110, 0.1, 'square', 0.05, 60),
        ];
      }
      // A deeper boom, when a mine reaches the ship's row.
      return [
        { kind: 'noise', from: 700, to: 40, dur: 0.5, filter: 'lowpass', q: 0.7, vol: 0.35 },
        tone(70, 0.5, 'sine', 0.35, 28),
      ];
    case 'heartBeat':
      // Lub-dub: two low thumps, the second softer, under the ring of shots going out.
      return [tone(70, 0.12, 'sine', 0.22, 38), tone(60, 0.1, 'sine', 0.14, 34, 0.16)];
    // Sector 4.
    case 'eggHatched':
      // A wet crack, then a chirp as the Diver breaks out (its dive whistle follows).
      return [
        { kind: 'noise', from: 1800, to: 400, dur: 0.08, filter: 'bandpass', q: 2, vol: 0.14 },
        tone(900, 0.08, 'square', 0.06, 1500, 0.05),
      ];
    case 'stingerAim':
      // A thin rising whine for as long as the line shows, so the bolt can be heard coming.
      return [tone(700, 0.85, 'sawtooth', 0.035, 2200)];
    case 'stingerFired':
      // A sharp hiss-snap: faster and brighter than an ordinary alien shot.
      return [
        tone(2400, 0.09, 'square', 0.08, 600),
        { kind: 'noise', from: 6000, to: 2000, dur: 0.08, filter: 'highpass', q: 0.8, vol: 0.08 },
      ];
    case 'resinWall':
      if (event.state === 'warn') {
        // A low creak, as the resin is marked.
        return [tone(95, 0.5, 'sawtooth', 0.05, 140)];
      }
      if (event.state === 'grow') {
        // A thick squelch as it grows in.
        return [
          { kind: 'noise', from: 300, to: 900, dur: 0.35, filter: 'lowpass', q: 3, vol: 0.14 },
          tone(70, 0.3, 'sine', 0.12, 110),
        ];
      }
      if (event.state === 'shrink') return [{ kind: 'noise', from: 900, to: 250, dur: 0.3, filter: 'lowpass', q: 2, vol: 0.06 }];
      return [];
    case 'reinforcements':
      // A rising three-note horn call from above.
      return arpeggio([392, 523, 659], 0.08, 'sawtooth', 0.07, 2);
    case 'queenShuffle':
      // The mirror court shifting: a glassy shimmer sliding down (and back up when the images merge).
      return event.decoys.length > 0 ? [tone(1760, 0.22, 'sine', 0.05, 880), tone(2217, 0.18, 'sine', 0.03, 1100, 0.04)] : arpeggio([880, 1320, 1760], 0.06, 'sine', 0.05);
    case 'mirageHit':
      // A shot passing through a false image: a hollow, airy ping.
      return [tone(1320, 0.07, 'sine', 0.035, 1500)];
    case 'wyrmDive':
      // The mark: a rising rattle as the Wyrm rears; the strike: a heavy falling crunch.
      return event.state === 'mark'
        ? [tone(220, 0.5, 'sawtooth', 0.05, 440), { kind: 'noise', from: 800, to: 2400, dur: 0.4, filter: 'bandpass', q: 3, vol: 0.03 }]
        : [tone(160, 0.35, 'square', 0.1, 50), { kind: 'noise', from: 1200, to: 150, dur: 0.3, filter: 'lowpass', q: 0.8, vol: 0.1 }];
    case 'rushBonus':
      // A bright run up for beating a boss under par.
      return arpeggio([784, 988, 1175, 1568], 0.06, 'square', 0.1, 3);
    case 'acidColumn':
      if (event.state === 'warn') {
        // A sizzling hiss that rises, as the column is marked.
        return [{ kind: 'noise', from: 1200, to: 4500, dur: 0.3, filter: 'bandpass', q: 1.5, vol: 0.1 }];
      }
      if (event.state === 'rain') {
        // A quiet fizz, two bands of noise, for as long as the rain falls.
        return [
          { kind: 'noise', from: 2500, to: 1800, dur: 1, filter: 'bandpass', q: 1.2, vol: 0.07 },
          { kind: 'noise', from: 4000, to: 3000, dur: 0.8, filter: 'bandpass', q: 1.5, vol: 0.04, delay: 0.1 },
        ];
      }
      // The rain stops in silence.
      return [];
    case 'specialChosen':
      // A soft confirm chime.
      return arpeggio([698, 880], 0.07, 'sine', 0.12, 2);
    case 'specialReady':
      // A rising sparkle. It can come round again, so it stays soft.
      return arpeggio([1047, 1319, 1568], 0.05, 'triangle', 0.07, 2);
    case 'specialFired':
      return specialParts(event.special);
    case 'pickupSpawned':
      // A tiny twinkle, since pickups appear often.
      return [tone(2093, 0.04, 'sine', 0.05), tone(3136, 0.05, 'sine', 0.04, undefined, 0.03)];
    case 'pickupCollected': {
      const pitch = pickupPitch(event.kind);
      return arpeggio([pitch, pitch * 1.25, pitch * 1.5, pitch * 2], 0.045, 'square', 0.09, 2);
    }
    case 'powerUpEnded':
      return [tone(740, 0.12, 'triangle', 0.09, 330)];
    case 'blast':
      // A small crunch, quieter than the kill it comes with.
      return [
        { kind: 'noise', from: 900, to: 120, dur: 0.18, filter: 'lowpass', q: 0.8, vol: 0.2 },
        tone(90, 0.15, 'square', 0.06, 50),
      ];
    case 'comboGuarded':
      // A soft ding, so the player knows the guard saved the combo.
      return [tone(1568, 0.25, 'sine', 0.1), tone(3136, 0.15, 'sine', 0.03)];
    case 'shotReflected':
      // A metallic ping: two inharmonic partials.
      return [tone(2600, 0.16, 'triangle', 0.1, 2000), tone(3900, 0.12, 'square', 0.03)];
    case 'bossLaunched':
      // A low thunk, then a whirr as the Drone leaves its bay.
      return [
        tone(140, 0.2, 'sine', 0.3, 50),
        { kind: 'noise', from: 400, to: 1600, dur: 0.5, filter: 'bandpass', q: 2, vol: 0.12, delay: 0.1 },
      ];
    case 'bossFired':
      // A low pew, quieter than the aliens' shots.
      return [tone(330, 0.2, 'triangle', 0.07, 120)];
    case 'bossPartHit':
      // An armour clank, with two inharmonic partials.
      return [tone(560, 0.08, 'square', 0.07, 480), tone(1190, 0.06, 'square', 0.04)];
    case 'coreBlocked':
      // A quiet, dull tick: the shot hit the shield.
      return [tone(900, 0.05, 'triangle', 0.04, 700)];
    case 'bossPartDestroyed':
      return [
        { kind: 'noise', from: 1600, to: 60, dur: 0.7, filter: 'lowpass', q: 0.7, vol: 0.45 },
        tone(70, 0.6, 'sine', 0.4, 30),
      ];
    case 'bossPhase':
      // An ominous two-note siren.
      return arpeggio([311, 233], 0.25, 'triangle', 0.12, 2);
    case 'bossKilled':
      // A long explosion, with the victory fanfare over its tail.
      return [
        { kind: 'noise', from: 2000, to: 40, dur: 1.4, filter: 'lowpass', q: 0.6, vol: 0.45 },
        tone(60, 1.2, 'sine', 0.4, 25),
        ...after(arpeggio([523, 659, 784, 1047], 0.12, 'square', 0.12, 3), 0.8),
      ];
    case 'synergyUnlocked':
      // A held major chord, its top note arriving last. Unlike the upgrade's pair, it is all sine.
      return [
        tone(523, 0.5, 'sine', 0.1),
        tone(659, 0.5, 'sine', 0.08),
        tone(784, 0.5, 'sine', 0.08),
        tone(1047, 0.6, 'sine', 0.06, undefined, 0.08),
      ];
  }
}

/** The same parts, starting `delay` seconds later. */
function after(parts: readonly Part[], delay: number): Part[] {
  return parts.map((part): Part => ({ ...part, delay: (part.delay ?? 0) + delay }));
}

/** A Special's sound: a deep boom, a shimmer, or a tape stop. */
function specialParts(special: SpecialId): Part[] {
  switch (special) {
    case 'pulseBomb':
      return [
        tone(110, 0.6, 'sine', 0.4, 40),
        { kind: 'noise', from: 300, to: 3000, dur: 0.4, filter: 'bandpass', q: 1.5, vol: 0.2 },
      ];
    case 'shieldBurst':
      return [
        tone(1568, 0.5, 'triangle', 0.08),
        tone(1976, 0.5, 'triangle', 0.07),
        tone(2349, 0.5, 'triangle', 0.06),
        tone(3136, 0.3, 'sine', 0.03, undefined, 0.1),
      ];
    case 'timeStop':
      // The pitch falls away, like a tape slowing to a stop.
      return [tone(660, 0.6, 'sawtooth', 0.08, 40)];
    case 'missileSwarm': {
      // A rising whoosh, with six launch blips over its first half, each one a little higher.
      const blips = Array.from(
        { length: 6 },
        (_, i): Part => tone(600 + i * 80, 0.035, 'square', 0.05, 900 + i * 80, i * 0.04),
      );
      return [{ kind: 'noise', from: 400, to: 3000, dur: 0.5, filter: 'bandpass', q: 1.2, vol: 0.12 }, ...blips];
    }
    case 'gravityWell':
      // A deep hum that sinks, with a filtered-noise sweep that swirls up and then back down.
      return [
        tone(180, 0.8, 'triangle', 0.18, 45),
        tone(90, 0.8, 'sine', 0.12, 40),
        { kind: 'noise', from: 250, to: 1400, dur: 0.4, filter: 'bandpass', q: 3, vol: 0.12 },
        { kind: 'noise', from: 1400, to: 250, dur: 0.4, filter: 'bandpass', q: 3, vol: 0.12, delay: 0.4 },
      ];
  }
}

export type UiSound = 'move' | 'confirm' | 'back' | 'unlock';

/**
 * The menu sounds: a tick for moving, a rising pair for confirming, a falling pair for going back,
 * and a bright fanfare for an unlock.
 */
export function uiParts(name: UiSound): Part[] {
  switch (name) {
    case 'move':
      return [tone(660, 0.04, 'square', 0.06)];
    case 'confirm':
      return arpeggio([880, 1320], 0.06, 'square', 0.1, 2);
    case 'back':
      return [tone(440, 0.09, 'square', 0.1, 330)];
    case 'unlock':
      // A rising major arpeggio that ends on a held chord.
      return [
        ...arpeggio([523, 659, 784], 0.08, 'square', 0.1),
        tone(1047, 0.56, 'square', 0.08, undefined, 0.24),
        tone(1319, 0.56, 'square', 0.07, undefined, 0.24),
        tone(1568, 0.56, 'square', 0.06, undefined, 0.24),
      ];
  }
}

interface Output {
  ctx: AudioContext;
  master: GainNode;
  noise: AudioBuffer;
}

export class Sound {
  private on: boolean;
  private level: number;
  private out: Output | null = null;
  /** When the voices of each cue finish, in AudioContext seconds. */
  private readonly voices = new Map<string, number[]>();
  /** When a player's shot last made a sound, in AudioContext seconds. */
  private lastFireAt = -Infinity;
  /** When a frequent cue (see CUE_GAP) last made a sound, in AudioContext seconds. */
  private readonly lastPlayedAt = new Map<Cue, number>();

  constructor(settings: SoundSettings = DEFAULT_SOUND_SETTINGS) {
    this.on = settings.enabled;
    this.level = clamp(settings.volume, 0, 1);
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    this.on = on;
    this.applyLevel();
  }

  /** 0 to 1. */
  get volume(): number {
    return this.level;
  }

  set volume(volume: number) {
    this.level = clamp(volume, 0, 1);
    this.applyLevel();
  }

  /** Creates the audio context. Call it from a user gesture: a key press, click or the end of a tap (a touch's pointerdown doesn't count); safe to call again. */
  unlock(): void {
    if (!this.out) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const master = ctx.createGain();
      master.gain.value = this.outputLevel();
      master.connect(ctx.destination);
      this.out = { ctx, master, noise: whiteNoise(ctx) };
    }
    // iOS also 'interrupts' a context after a call or a screen lock; resume covers both.
    const state: string = this.out.ctx.state;
    if (state === 'suspended' || state === 'interrupted') void this.out.ctx.resume().catch(() => {});
  }

  /** The audio context once unlock() has made one, for the music to play through. */
  get context(): AudioContext | null {
    return this.out?.ctx ?? null;
  }

  /** Plays the sound for each event that happened during a step. */
  handle(events: readonly RunEvent[]): void {
    for (const event of events) {
      if (event.type === 'playerFired') {
        if (!playerFireReady(this.lastFireAt, this.now())) continue;
        if (this.play(event.type, partsFor(event))) this.lastFireAt = this.now();
      } else {
        const cue = cueOf(event);
        const gap = CUE_GAP[cue];
        if (gap === undefined) {
          this.play(cue, partsFor(event));
        } else if (cueReady(this.lastPlayedAt.get(cue) ?? -Infinity, this.now(), gap)) {
          if (this.play(cue, partsFor(event))) this.lastPlayedAt.set(cue, this.now());
        }
      }
    }
  }

  /** Plays a menu sound. */
  ui(name: UiSound): void {
    this.play(`ui:${name}`, uiParts(name));
  }

  private outputLevel(): number {
    return this.on ? MAX_LEVEL * this.level : 0;
  }

  private applyLevel(): void {
    if (this.out) this.out.master.gain.setTargetAtTime(this.outputLevel(), this.out.ctx.currentTime, 0.02);
  }

  private now(): number {
    return this.out?.ctx.currentTime ?? 0;
  }

  /** Schedules a cue now, unless it is off, not unlocked, or already at its voice limit. */
  private play(cue: string, parts: readonly Part[]): boolean {
    const out = this.out;
    if (!out || !this.on) return false;
    const t = out.ctx.currentTime;
    const ends = admitVoice(this.voices.get(cue) ?? [], t, soundLength(parts));
    if (!ends) return false;
    this.voices.set(cue, ends);
    for (const part of parts) this.schedule(out, part, t);
    return true;
  }

  private schedule(out: Output, part: Part, t0: number): void {
    const { ctx, master } = out;
    const t = t0 + (part.delay ?? 0);
    if (part.kind === 'tone') {
      const osc = ctx.createOscillator();
      osc.type = part.wave;
      osc.frequency.setValueAtTime(part.freq, t);
      if (part.to) osc.frequency.exponentialRampToValueAtTime(part.to, t + part.dur);
      osc.connect(envelope(ctx, t, part)).connect(master);
      osc.start(t);
      osc.stop(t + part.dur + 0.05);
    } else {
      const src = ctx.createBufferSource();
      src.buffer = out.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = part.filter;
      filter.Q.value = part.q;
      filter.frequency.setValueAtTime(part.from, t);
      filter.frequency.exponentialRampToValueAtTime(part.to, t + part.dur);
      src.connect(filter).connect(envelope(ctx, t, part)).connect(master);
      src.start(t, Math.random() * 0.5);
      src.stop(t + part.dur + 0.05);
    }
  }
}

/** A quick attack and an exponential fade out over the part's length. */
function envelope(ctx: AudioContext, t: number, part: Part): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, part.vol), t + attackTime(part.dur));
  gain.gain.exponentialRampToValueAtTime(0.0001, t + part.dur);
  return gain;
}

function whiteNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/**
 * The saved sound settings. Missing, corrupt or unreadable storage gives the defaults; a value
 * of the wrong type falls back to its default, and a volume is kept within 0 to 1.
 */
export function loadSoundSettings(storage: StorageLike): SoundSettings {
  const saved = readSettings(storage);
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : DEFAULT_SOUND_SETTINGS.enabled,
    volume:
      typeof saved.volume === 'number' && Number.isFinite(saved.volume)
        ? clamp(saved.volume, 0, 1)
        : DEFAULT_SOUND_SETTINGS.volume,
  };
}

/**
 * Saves the sound settings. Other settings already under the key are kept. If storage is full or
 * blocked, the settings still apply for this visit.
 */
export function saveSoundSettings(storage: StorageLike, settings: SoundSettings): void {
  try {
    const value = {
      ...readSettings(storage),
      enabled: settings.enabled,
      volume: clamp(settings.volume, 0, 1),
    };
    storage.setItem(SETTINGS_KEY, JSON.stringify(value));
  } catch {
    // Can't remember the settings; they still apply for this visit.
  }
}

/**
 * The saved music settings, under the same key as the sound ones. Missing, corrupt or unreadable
 * storage gives the defaults; a value of the wrong type falls back to its default, and a volume is
 * kept within 0 to 1.
 */
export function loadMusicSettings(storage: StorageLike): MusicSettings {
  const saved = readSettings(storage);
  return {
    enabled: typeof saved.music === 'boolean' ? saved.music : DEFAULT_MUSIC_SETTINGS.enabled,
    volume:
      typeof saved.musicVolume === 'number' && Number.isFinite(saved.musicVolume)
        ? clamp(saved.musicVolume, 0, 1)
        : DEFAULT_MUSIC_SETTINGS.volume,
  };
}

/**
 * Saves the music settings. Other settings already under the key are kept, the sound ones
 * included. If storage is full or blocked, the settings still apply for this visit.
 */
export function saveMusicSettings(storage: StorageLike, settings: MusicSettings): void {
  try {
    const value = {
      ...readSettings(storage),
      music: settings.enabled,
      musicVolume: clamp(settings.volume, 0, 1),
    };
    storage.setItem(SETTINGS_KEY, JSON.stringify(value));
  } catch {
    // Can't remember the settings; they still apply for this visit.
  }
}

/** The saved settings object, or an empty one if there is nothing readable. */
function readSettings(storage: StorageLike): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SETTINGS_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}
