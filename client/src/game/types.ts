import type { Rng } from './rng';

// The shapes the simulation, input, rendering and UI all share. The simulation works in art
// pixels with the origin at the centre of the playfield and y pointing up, so the renderer can
// use these coordinates as world units directly:
//
//   x from -FIELD_WIDTH / 2 (left) to FIELD_WIDTH / 2 (right)
//   y from -FIELD_HEIGHT / 2 (bottom) to FIELD_HEIGHT / 2 (top)
//
// Everything here is plain data, so a run can be inspected, cloned or replayed in tests.

/** What one player asks their ship to do during a simulation step. */
export interface ShipInput {
  /** Steering from a stick or keys, -1 (full left) to 1 (full right). Moves at the ship's speed. */
  move: number;
  /**
   * Art pixels to shift the ship sideways, from a touch drag. Added to the ship's pending drag,
   * which the sim plays out over the next steps at a capped speed. The game loop reads input
   * once per frame (reading drains the touch drag), adds the drag to a carry, and passes the
   * carry to the next sim step that runs, then zeroes it, so frames with no sim step lose nothing.
   */
  drag: number;
  /** Fire is held. The ship fires whenever its cooldown allows. */
  fire: boolean;
  /**
   * The Special button was pressed. Like drag, the game loop carries a press to the next sim step
   * that runs and then clears it, so one press fires the Special at most once.
   */
  special: boolean;
}

export const NO_INPUT: ShipInput = { move: 0, drag: 0, fire: false, special: false };

/** An axis-aligned box: centre and half sizes, in art pixels. */
export interface Box {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

/** A ship's numbers, which upgrades change. */
export interface PlayerStats {
  /** Top sideways speed, art pixels per second. */
  speed: number;
  /** Seconds between volleys while fire is held. */
  fireInterval: number;
  /** Upward speed of the ship's shots, art pixels per second. */
  shotSpeed: number;
  /** Shots per volley, fanned out from the nose. */
  shotsPerVolley: number;
  /** Angle between neighbouring shots of a volley, radians (0 = side by side, straight up). */
  spreadAngle: number;
  /** Aliens each shot can pass through after the first. */
  pierce: number;
  /** Damage each shot does (1 = one hit point). */
  damage: number;
  /** How hard shots steer toward the nearest alien, radians per second (0 = straight). */
  homing: number;
  /** Times a shot bounces off the side walls. */
  ricochet: number;
  /** Hits absorbed each wave before a life is lost. Refilled at the start of every wave. */
  shieldPerWave: number;
  /** Misses forgiven each wave before one breaks the combo. Refilled at the start of every wave. */
  comboGuard: number;
  /** Pickups within this distance drift to the ship, art pixels (0 = off). */
  magnetRadius: number;
  /** Chance a kill bursts and damages the aliens around it, 0 to 1. */
  bombOnKill: number;
  /** Every Nth volley adds one big piercing shot (0 = off). */
  overchargeEvery: number;
  /** Wingmen flying beside the ship and firing with it. */
  wingmen: number;
  /** Multiplier on enemy shot speed (1 = normal; the slow field lowers it). */
  enemyShotSpeed: number;
  /** Chain Spark: aliens a hit arcs on to, 1 damage each (0 = off). */
  chain: number;
  /** Scavenger: multiplier on power-up durations (1 = normal). */
  powerUpTime: number;
  /** Scavenger: multiplier on the chance a kill drops a power-up (1 = normal). */
  dropRate: number;
  /** Overclock: multiplier on Special meter gains (1 = normal). */
  chargeRate: number;
  /** Last Stand: multiplier on the fire interval while on the last life (1 = off; lower fires faster). */
  lastStand: number;
  /** The Siege's heavy bolts: the ship's own shots tunnel through bunkers (0 = off). */
  tunnel: number;
}

/** The ships. A new player has the Breaker; milestones unlock the rest. */
export type ShipId = 'breaker' | 'interceptor' | 'lancer' | 'bastion' | 'arc' | 'siege';

/** A ship's starting point: what the ship card shows and what a run begins with. */
export interface ShipDef {
  id: ShipId;
  name: string;
  /** One short line for the ship card: the trade-off. */
  description: string;
  lives: number;
  /** Starting stats, before upgrades. The Breaker's are BASE_STATS. */
  stats: Readonly<PlayerStats>;
}

/** Short, strong, timed boosts that fall as pickups. */
export type PowerUpKind = 'spread' | 'laser' | 'slow' | 'helper';

/** A power-up a ship has running. */
export interface ActivePowerUp {
  kind: PowerUpKind;
  /** Seconds left. */
  timeLeft: number;
}

/** A power-up falling down the field, waiting to be caught. */
export interface Pickup {
  id: number;
  kind: PowerUpKind;
  x: number;
  y: number;
}

/** The Special a player chose for this run. */
export type SpecialId = 'pulseBomb' | 'shieldBurst' | 'timeStop' | 'missileSwarm' | 'gravityWell';

export interface PlayerState {
  /** Index in RunState.players. */
  id: number;
  /** The ship flown this run. */
  ship: ShipId;
  x: number;
  /** Sideways velocity, art pixels per second (for banking the model). */
  vx: number;
  /** Touch drag still to play out, art pixels. */
  pendingDrag: number;
  lives: number;
  /** Seconds until the ship can fire again. */
  cooldown: number;
  /** Seconds of safety left after a hit. */
  invulnerable: number;
  /** Shield hits left this wave. */
  shield: number;
  /** Combo-breaking misses still forgiven this wave. */
  comboGuardLeft: number;
  /** Volleys fired this run, for the overcharge count. */
  volleys: number;
  stats: PlayerStats;
  /** Upgrades taken this run, in the order picked. */
  upgrades: UpgradeId[];
  /** Synergies unlocked this run, in the order unlocked. */
  synergies: SynergyId[];
  /** Power-ups running now; at most one of each kind (catching another refreshes it). */
  powerUps: ActivePowerUp[];
  /** The Special chosen for this run, or null before the choice. */
  special: SpecialId | null;
  /** Special meter, 0 to 1. The Special can fire at 1. */
  specialCharge: number;
  /** Seconds left of a Shield Burst: untouchable, and enemy shots that hit the ship bounce back. */
  burst: number;
  /** Seconds until the laser's next damage tick (the laser has its own timer, apart from `cooldown`). */
  laserTimer: number;
  /** Bulwark synergy: seconds until a used shield hit comes back (absent or 0 = none pending). */
  shieldRegen?: number;
  /** Bulwark synergy: true once this wave's regeneration has been used. Cleared at wave start. */
  bulwarkUsed?: boolean;
}

/**
 * What fired a shot. 'normal' covers the ship, wingmen and the helper drone; 'overcharge' is the
 * big piercing shot; 'lance' is the Lance synergy's piercing bolt; 'enemy' is any alien or boss
 * shot; 'reflected' is an enemy shot a Shield Burst sent back up; 'missile' is one of Missile
 * Swarm's homing missiles.
 */
export type ShotKind = 'normal' | 'overcharge' | 'lance' | 'enemy' | 'reflected' | 'missile';

export type ShotOwner = 'player' | 'alien';

/**
 * The volley id of a shot that can no longer count as a miss: its volley has already hit
 * something, or it's an extra shot (lance, overcharge, wingman, helper) that never counts.
 */
export const VOLLEY_HIT = -1;

export interface Shot {
  id: number;
  owner: ShotOwner;
  kind: ShotKind;
  /** For a player's shot: whose it is. */
  playerId: number | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Aliens this shot can still pass through. */
  pierceLeft: number;
  /** Damage on hit. */
  damage: number;
  /** Steering toward the nearest alien, radians per second (0 = straight). */
  homing: number;
  /** Wall bounces left. */
  bouncesLeft: number;
  /** Aliens this shot has hit. */
  hits: number;
  /** Wall bounces so far (absent = none), so the Seekers synergy boosts a shot only once. */
  bounces?: number;
  /** Run time of this shot's last `bunkerHit` event, so a piercing shot tunnelling a bunker reports it only now and then. */
  bunkerHitAt?: number;
  /** A Siege's heavy bolt: it tunnels through bunkers like a lance (absent = no). */
  tunnel?: boolean;
  /** A Stinger's bolt (sector 4): fast, along the line it marked; drawn as a sting (absent = no). */
  sting?: boolean;
  /**
   * The volley this shot was fired in (shots fired together share it). A volley is a miss, and
   * breaks the combo, only when every shot in it has left the field with 0 hits.
   */
  volley: number;
}

/**
 * A ship's laser while the laser power-up runs: a beam straight up from the nose to the first
 * thing it touches, doing damage over time. Recomputed every step.
 */
export interface Beam {
  playerId: number;
  x: number;
  /** Where the beam stops: the bottom of what it hit, or the top of the field. */
  topY: number;
}

/**
 * 'splitter' breaks into two 'mini' drones when killed (sector 2); minis fly free. Sector 3:
 * 'warper' blinks to an empty slot the first time a hit doesn't kill it; 'mender' heals its
 * damaged neighbours every few seconds. Sector 4: 'egg' hatches into a Diver that dives at once;
 * 'stinger' marks a line at the ship, then fires a fast bolt along it.
 */
export type AlienKind = 'drone' | 'warden' | 'diver' | 'carrier' | 'splitter' | 'mini' | 'warper' | 'mender' | 'egg' | 'stinger';

/**
 * Where an alien is: in its formation slot, swooping at the player, flying back to its slot, or
 * (for a Drone launched by a boss) flying free toward the player's row.
 */
export type AlienMode = 'formation' | 'diving' | 'returning' | 'free';

/** The curve a diving alien follows: where it left the formation and the x it swoops towards. */
export interface DivePath {
  fromX: number;
  fromY: number;
  toX: number;
}

export interface Alien {
  id: number;
  kind: AlienKind;
  hp: number;
  /** The alien's slot in the formation grid (-1 for a free alien with no slot). */
  col: number;
  row: number;
  x: number;
  y: number;
  mode: AlienMode;
  /** Seconds into the current dive or return, for following its path. */
  modeTime: number;
  /** Seconds left of the white hit-flash, for the renderer. */
  flash: number;
  /** The path of the current dive. Only set while `mode` is `diving`. */
  dive?: DivePath;
  /** Velocity of a free alien, art pixels per second. */
  vx?: number;
  vy?: number;
  /** Warper: true once it has blinked (it blinks only once). */
  warped?: boolean;
  /** Warper: seconds left of its warp-in at the new slot; shots pass through it meanwhile. */
  warp?: number;
  /** Mender: seconds until its next healing pulse. */
  mendTimer?: number;
  /** Egg: seconds until it hatches (enemy time, counted only in formation). */
  hatch?: number;
  /** Stinger: seconds until it next takes aim (enemy time, counted only in formation, and not while aiming). */
  stingTimer?: number;
  /** Stinger: the line it is aiming along (radians, from straight right; −π/2 is straight down) and seconds until it fires. */
  aim?: { angle: number; timeLeft: number };
}

export interface FormationState {
  /** Offset of the whole formation from its starting position, art pixels. */
  offsetX: number;
  offsetY: number;
  /** Marching direction: 1 right, -1 left. */
  dir: 1 | -1;
  /** Aliens alive at the start of the wave, for speeding up as it thins. */
  startCount: number;
  /**
   * Set on waves with the 'split' behaviour: the formation's left and right halves march on
   * their own for a while, then regroup. The formation module owns this state's details and
   * may add optional fields; aliens know their half from their column.
   */
  split?: SplitState;
  /**
   * Set on waves with the 'weave' behaviour: rows march in opposite directions on top of the
   * formation's march. Even rows (0, 2, …) are shifted by +offset, odd rows by −offset.
   */
  weave?: WeaveState;
  /**
   * Set on waves with the 'pincer' behaviour: seconds left of the fly-in, during which the two
   * halves sweep in from the sides to their slots and the formation neither marches, fires nor
   * dives. Absent or 0 once docked.
   */
  entry?: number;
  /** Set once a wave with `reinforce` has had its reinforcement row (sector 4). */
  reinforced?: boolean;
}

export interface WeaveState {
  /** The rows' extra sideways shift, art pixels (see FormationState.weave). */
  offset: number;
  /** Which way the offset is moving: 1 growing, -1 shrinking. */
  dir: 1 | -1;
}

export interface SplitState {
  /** joined: marching as one; apart: halves marching on their own; regrouping: closing back up. */
  mode: 'joined' | 'apart' | 'regrouping';
  /** Seconds in the current mode. */
  modeTime: number;
  /** Each half's extra sideways offset on top of the formation's, and its own direction. */
  leftOffsetX: number;
  rightOffsetX: number;
  leftDir: 1 | -1;
  rightDir: 1 | -1;
  /** The first column of the right half. */
  splitColumn: number;
}

/** Things a wave's formation can do beyond marching. */
export type FormationBehaviour = 'split' | 'pairedDives' | 'weave' | 'pincer';

/** Which sector a wave belongs to; the renderer and UI give each its own look and banner. */
export type Sector = 1 | 2 | 3 | 4;

/**
 * A destructible bunker above the ship's row. Its shape is a pixel mask that both sides' shots
 * (and aliens flying through it) erode. Bunkers are rebuilt at the start of each sector and
 * persist through its waves.
 */
export interface Bunker {
  id: number;
  /** Bottom-left corner of the mask, in field coordinates. */
  x: number;
  y: number;
  /** Mask size in art pixels. */
  width: number;
  height: number;
  /** One byte per pixel, row by row from the bottom row up: 1 solid, 0 gone. */
  mask: Uint8Array;
  /** Goes up every time the mask changes, so the renderer knows to redraw it. */
  version: number;
}

/** A Hive Mind beam: telegraphed along an angle, then deadly for a short time. */
export interface BossBeam {
  /** Angle from the core, radians (−π/2 is straight down). Beams sweep, so it changes. */
  angle: number;
  /** Sweep speed, radians per second. */
  sweep: number;
  state: 'warn' | 'fire';
  /** Seconds left in the current state. */
  timeLeft: number;
}

export type BossKind = 'broodMother' | 'hiveMind' | 'hiveHeart' | 'hiveQueen' | 'hiveWyrm';

/** The pieces of a boss you can shoot. Plates shield the core; bays launch Drones. */
/**
 * The pieces of a boss you can shoot. Brood Mother: plates shield the core; bays launch Drones.
 * Hive Mind: ring segments orbit the core and block shots that don't pass through a gap.
 * Hive Heart: four veins feed and shield the heart (its core) until they are cut.
 */
export type BossPartKind = 'plate' | 'bay' | 'core' | 'segment' | 'vein' | 'wing' | 'coil';

export interface BossPart {
  id: number;
  kind: BossPartKind;
  /** Hit points left; 0 means destroyed (it stays in the list so the renderer can show the wreck). */
  hp: number;
  maxHp: number;
  /** Centre relative to the boss's centre, art pixels. */
  dx: number;
  dy: number;
  halfWidth: number;
  halfHeight: number;
  /** Seconds left of the white hit-flash. */
  flash: number;
}

export interface BossState {
  kind: BossKind;
  /** Centre of the boss. */
  x: number;
  y: number;
  vx: number;
  /** 1-based phase; changes are announced with a bossPhase event. */
  phase: number;
  /** Seconds into the current phase. */
  phaseTime: number;
  parts: BossPart[];
  /** Seconds until the next Drone launch and the next volley. */
  launchTimer: number;
  fireTimer: number;
  /** Seconds the boss is stunned (a Pulse Bomb); it neither moves nor fires. */
  stun: number;
  /** Hive Mind: the ring's current rotation, radians; segment offsets follow it. */
  ringAngle?: number;
  /** Hive Mind: beams being telegraphed or firing. */
  beams?: BossBeam[];
  /** Hive Mind: the ring's turning speed (signed, radians per second) and direction it is heading, 1 or -1. */
  ringSpeed?: number;
  ringDir?: 1 | -1;
  /** Hive Mind: seconds until the ring next reverses (phase 2) and until the next beam wave (counts only while no beam is out). */
  ringTimer?: number;
  beamTimer?: number;
  /** Hive Mind: the phase 3 spiral's current rotation, radians. */
  spiralAngle?: number;
  /**
   * Hive Heart: seconds until its next beat (each beat fires a ring of shots with a gap), and how
   * many beats it has made. heart.ts may add more optional fields here, prefixed `heart`.
   */
  beatTimer?: number;
  beats?: number;
  /** Hive Heart, phase 3: seconds until the echo ring follows the beat's ring (0 or absent: none pending), and that ring's gap angle, radians. */
  heartEcho?: number;
  heartEchoGap?: number;
  /** Hive Queen: which wing fans next (0 left, 1 right). */
  queenWing?: number;
  /** Hive Queen, phase 2: the false images' x (the real one is at x); empty otherwise. */
  queenDecoys?: number[];
  /** Hive Queen, phase 2: seconds until the images trade places, and which image fires next. */
  queenShuffle?: number;
  queenImage?: number;
  /** Hive Queen, phase 3: the sweeping spray's angle (radians) and the way it is turning. */
  queenSpray?: number;
  queenSprayDir?: 1 | -1;
  /** Hive Wyrm: the figure eight's path parameter (radians), the head's trail (x, y pairs, oldest first), a dive under way, and seconds to the next. */
  wyrmT?: number;
  wyrmTrail?: number[];
  wyrmDive?: { state: 'mark' | 'down' | 'up'; timeLeft: number; x: number; fromX: number; fromY: number } | null;
  wyrmDiveTimer?: number;
}

/**
 * One wave, as data. Each string in `rows` is one row of the formation, top row first, one
 * character per column: 'w' warden, 'd' drone, 'v' diver, 'c' carrier, 's' splitter, 't' warper, 'm' mender,
 * 'e' egg, 'g' stinger, '.' empty slot. A boss
 * wave sets `boss` and usually has no rows.
 */
export interface WaveDef {
  rows: readonly string[];
  /** Sideways marching speed with the full formation, art pixels per second. */
  marchSpeed: number;
  /** Formation shots per second across the whole formation. */
  fireRate: number;
  /** Dives started per second across the formation's divers. */
  diveRate: number;
  boss?: BossKind;
  sector: Sector;
  behaviours?: readonly FormationBehaviour[];
  /** Extra hit points for every alien in the formation (sector 3's armoured hive; absent = none). */
  armour?: number;
  /** Mines drifting down per second (sector 3; absent = none). */
  mineRate?: number;
  /** Acid rain columns started per second (sector 3; absent = none). */
  acidRate?: number;
  /**
   * Sector 4: a row of aliens (same letters as `rows`) that flies in from the top and docks just
   * above the formation once it is down to half its aliens. At most as long as the widest row.
   */
  reinforce?: string;
  /** Resin walls started per second (sector 4; absent = none). */
  wallRate?: number;
}

/**
 * A resin wall (sector 4): marked at one side of the ship's row while 'warn', then it grows in
 * from that wall, holds and shrinks back. While it has any width it pushes ships out of it.
 */
export interface ResinWall {
  id: number;
  /** Which wall it grows from: -1 left, 1 right. */
  side: -1 | 1;
  state: 'warn' | 'grow' | 'hold' | 'shrink';
  /** Seconds left in the current state. */
  timeLeft: number;
  /** How far it reaches in from its wall right now, art pixels (0 while 'warn'). */
  width: number;
}

/** A mine drifting down the field (sector 3). A player's shot bursts it; see hazards.ts. */
export interface Mine {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** A column of acid rain (sector 3): marked at the top while 'warn', then 'rain' hurts ships and eats bunkers. */
export interface AcidColumn {
  id: number;
  /** Centre x and half width, art pixels. */
  x: number;
  halfWidth: number;
  state: 'warn' | 'rain';
  /** Seconds left in the current state. */
  timeLeft: number;
}

export type UpgradeId =
  | 'twinShot'
  | 'rapidFire'
  | 'piercing'
  | 'extraLife'
  | 'shieldPulse'
  | 'thrusters'
  | 'homing'
  | 'ricochet'
  | 'comboGuard'
  | 'magnet'
  | 'bombOnKill'
  | 'overcharge'
  | 'wingman'
  | 'slowField'
  | 'doubleTap'
  | 'chainSpark'
  | 'scavenger'
  | 'overclock'
  | 'lastStand';

export type Rarity = 'common' | 'uncommon' | 'rare';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  /** One short sentence for the pick card. */
  description: string;
  rarity: Rarity;
  /** How many times one run can take it. */
  maxStacks: number;
}

/** Stronger forms unlocked by holding a pair of upgrades. */
export type SynergyId = 'lance' | 'afterburner' | 'bulwark' | 'seekers' | 'chainReaction' | 'storm' | 'battery';

export interface SynergyDef {
  id: SynergyId;
  name: string;
  /** One short sentence for the pick card and the unlock toast. */
  description: string;
  /** Holding at least one of each unlocks it. */
  needs: readonly [UpgradeId, UpgradeId];
}

/** A Gravity Well's vortex: it pulls enemy shots and free aliens in and grinds them. */
export interface GravityWell {
  x: number;
  y: number;
  /** Seconds left. */
  timeLeft: number;
  /** Who fired it, for scoring its kills. */
  playerId: number;
}

/** A normal run plays the waves in order; Boss Rush plays only the boss waves, back to back. */
export type RunMode = 'normal' | 'bossRush';

/** Boss Rush's progress through its bosses. */
export interface RushState {
  /** The wave indices it plays, in order (the boss waves; the Hive Wyrm plays on the Hive Mind's wave). */
  stages: readonly number[];
  /** The boss of each stage. */
  bosses: readonly BossKind[];
  /** Index into `stages` of the boss being fought (or next). */
  stage: number;
  /** Upgrade picks still to take before the first boss. */
  picksLeft: number;
  /** Seconds of play so far, the clear time (wave intros and fights; not picks or the Special choice). */
  time: number;
  /** Seconds into the current boss's fight, for its time bonus. */
  stageTime: number;
}

/** What a run starts with, from the player's choices and unlocks. */
export interface RunOptions {
  /** 'bossRush' plays the boss waves back to back (default 'normal'). */
  mode?: RunMode;
  /** The ship for each player, by player index (default: the Breaker). */
  ships?: readonly ShipId[];
  /** The upgrades the run may offer (default: every upgrade). */
  upgrades?: readonly UpgradeId[];
  /** Rival bosses unlocked (the Hive Wyrm): each has an even chance of taking its wave in a normal run. */
  rivals?: readonly BossKind[];
  /** The chance an unlocked rival takes its wave, 0 to 1 (default RIVAL_CHANCE; testing can force it). */
  rivalChance?: number;
}

/**
 * - `chooseSpecial`: before wave 1, waiting for the player to pick a Special for the run.
 * - `waveIntro`: a short pause with the wave's banner before aliens move.
 * - `playing`: the wave is on.
 * - `upgradePick`: the wave is clear and the run waits for the player to pick an upgrade.
 * - `won`: the last wave is clear. `lost`: out of lives, or the formation reached the ship's row.
 */
export type RunPhase = 'chooseSpecial' | 'waveIntro' | 'playing' | 'upgradePick' | 'won' | 'lost';

export interface RunState {
  phase: RunPhase;
  /** Seconds spent in the current phase. */
  phaseTime: number;
  /**
   * Seconds of play since the run began: counts during wave intros and play, never resets. For
   * anything that needs a steady clock across phases, like the helper drone's orbit.
   */
  time: number;
  /** Index into the wave list. */
  wave: number;
  players: PlayerState[];
  aliens: Alien[];
  shots: Shot[];
  /** Power-ups falling down the field. */
  pickups: Pickup[];
  /** The current sector's bunkers (rebuilt at the start of each sector). */
  bunkers: Bunker[];
  /** Lasers firing this step (one per ship with the laser power-up and fire held). */
  beams: Beam[];
  /** The boss of a boss wave, or null. */
  boss: BossState | null;
  formation: FormationState;
  /** Seconds left of Time Stop: aliens, the boss and enemy shots are frozen. */
  freeze: number;
  /** Seconds left of the slow power-up: aliens, the boss and enemy shots run at half speed. */
  slow: number;
  /** Seconds the formation is stunned by a Pulse Bomb: it neither moves nor fires. */
  stun: number;
  score: number;
  /** Current combo multiplier, 1 to 8. */
  combo: number;
  /** Highest combo reached this run. */
  bestCombo: number;
  /** The three upgrades on offer while phase is `upgradePick`, otherwise empty. */
  offer: UpgradeId[];
  /** The upgrades this run may offer: the player's unlocked ones (RunOptions.upgrades). */
  upgradePool: UpgradeId[];
  /** Gravity Well: the vortex while it lasts, or null. */
  well: GravityWell | null;
  /** Sector 3 hazards: mines drifting down and acid rain columns. Cleared at every wave start. */
  mines: Mine[];
  acid: AcidColumn[];
  /** Seconds until the next mine and the next acid column (counted on enemy time). */
  mineTimer: number;
  acidTimer: number;
  /** Sector 4's resin walls, and seconds until the next one (enemy time). Cleared at every wave start. */
  walls: ResinWall[];
  wallTimer: number;
  mode: RunMode;
  /** Boss Rush's progress, or null in a normal run. */
  rush: RushState | null;
  /** A rival boss that takes the place of a wave's usual boss this run (rolled at the start), or null. */
  rival: { wave: number; boss: BossKind } | null;
  rng: Rng;
  /** The next id to hand out to a shot, alien, pickup or boss part. */
  nextId: number;
}

/** Things that happened during a step, for sound, effects, rumble and the HUD to react to. */
export type RunEvent =
  | { type: 'specialChosen'; playerId: number; special: SpecialId }
  | { type: 'waveStart'; wave: number }
  | { type: 'playerFired'; playerId: number; shots: number }
  | { type: 'alienFired'; x: number; y: number }
  | { type: 'alienHit'; alienId: number; kind: AlienKind; x: number; y: number }
  | { type: 'alienKilled'; alienId: number; kind: AlienKind; x: number; y: number; points: number; combo: number }
  | { type: 'diveStart'; alienId: number }
  | { type: 'comboBroken'; combo: number }
  | { type: 'comboGuarded'; playerId: number }
  | { type: 'shieldHit'; playerId: number }
  | { type: 'playerHit'; playerId: number; livesLeft: number }
  | { type: 'blast'; x: number; y: number; radius: number }
  | { type: 'pickupSpawned'; pickupId: number; kind: PowerUpKind; x: number; y: number }
  | { type: 'pickupCollected'; playerId: number; pickupId: number; kind: PowerUpKind }
  | { type: 'powerUpEnded'; playerId: number; kind: PowerUpKind }
  | { type: 'specialReady'; playerId: number }
  | { type: 'specialFired'; playerId: number; special: SpecialId; x: number; y: number }
  | { type: 'shotReflected'; x: number; y: number }
  | { type: 'bossLaunched'; alienId: number }
  | { type: 'bossFired'; x: number; y: number }
  | { type: 'bossPartHit'; partId: number; part: BossPartKind; x: number; y: number }
  // A player's shot (or the laser, a few times a second) stopped by the shielded core: no damage.
  | { type: 'coreBlocked'; x: number; y: number }
  // A destroyed core has no bossPartDestroyed: its bossKilled is the event for it.
  | { type: 'bossPartDestroyed'; partId: number; part: BossPartKind; x: number; y: number; points: number }
  | { type: 'bossPhase'; phase: number }
  | { type: 'bossKilled'; kind: BossKind; x: number; y: number; points: number }
  | { type: 'waveClear'; wave: number }
  | { type: 'upgradePicked'; playerId: number; upgrade: UpgradeId }
  | { type: 'synergyUnlocked'; playerId: number; synergy: SynergyId }
  | { type: 'sectorStart'; sector: Sector }
  | { type: 'bunkerHit'; bunkerId: number; x: number; y: number }
  | { type: 'alienSplit'; alienId: number; x: number; y: number }
  | { type: 'formationSplit' }
  | { type: 'formationRegroup' }
  | { type: 'bossBeam'; state: 'warn' | 'fire'; angle: number }
  | { type: 'chainSpark'; fromX: number; fromY: number; toX: number; toY: number }
  | { type: 'wellConsumed'; x: number; y: number }
  // Sector 3.
  | { type: 'alienWarped'; alienId: number; fromX: number; fromY: number; toX: number; toY: number }
  | { type: 'mendPulse'; alienId: number; x: number; y: number; healed: readonly { alienId: number; x: number; y: number }[] }
  | { type: 'mineSpawned'; mineId: number; x: number; y: number }
  // A mine went off: shot by a player (damaging aliens in `radius`), against a bunker, or at the ship's row.
  | { type: 'mineBurst'; mineId: number; x: number; y: number; radius: number; cause: 'shot' | 'bunker' | 'ground' }
  | { type: 'acidColumn'; columnId: number; state: 'warn' | 'rain' | 'end'; x: number; halfWidth: number }
  // The Hive Heart beats: a ring of shots goes out (`gapAngle` is where the ring's gap is, radians).
  | { type: 'heartBeat'; x: number; y: number; phase: number; gapAngle: number }
  // Sector 4.
  | { type: 'eggHatched'; alienId: number; x: number; y: number }
  | { type: 'stingerAim'; alienId: number; x: number; y: number; angle: number }
  | { type: 'stingerFired'; alienId: number; x: number; y: number; angle: number }
  | { type: 'resinWall'; wallId: number; side: -1 | 1; state: 'warn' | 'grow' | 'shrink' | 'end' }
  | { type: 'reinforcements'; count: number }
  // The Hive Queen: her images took new spots (x is the real one; decoys empty once they merge), and a shot met a false image.
  | { type: 'queenShuffle'; x: number; decoys: readonly number[] }
  | { type: 'mirageHit'; x: number; y: number }
  // The Hive Wyrm dives: the ship's spot is marked (x on the ship's row), then the head strikes at the bottom of its swoop.
  | { type: 'wyrmDive'; state: 'mark' | 'strike'; x: number; y: number }
  // Boss Rush: a boss beaten under par scores a time bonus.
  | { type: 'rushBonus'; stage: number; seconds: number; points: number }
  | { type: 'won' }
  | { type: 'lost'; reason: 'lives' | 'invaded' };
