import { inject, pageview } from '@vercel/analytics';
import { injectSpeedInsights } from '@vercel/speed-insights';
import './style.css';
import './cel.css';
import { autopilot } from './app/autopilot';
import { duckFor, musicState, stingerFor } from './app/director';
import type { Mode } from './app/director';
import { loadLastShip, saveLastShip } from './app/lastship';
import { RunLog } from './app/runlog';
import { safeStorage } from './app/storage';
import { Sound, loadMusicSettings, loadSoundSettings, saveMusicSettings, saveSoundSettings } from './game/audio';
import { bossDefeated } from './game/boss';
import { Controls } from './game/controls';
import { GamepadInput } from './game/gamepad';
import { Keyboard } from './game/input';
import { FIELD_WIDTH } from './game/playfield';
import {
  MILESTONES,
  bossRushUnlocked,
  emptyProgress,
  exportCode,
  importCode,
  loadProgress,
  saveProgress,
  unlockedShips,
  unlockedRivals,
  unlockedUpgrades,
} from './game/progress';
import type { MilestoneDef, Progress } from './game/progress';
import { RECORDS_KEY, addRecord, bestScore, loadRecords } from './game/records';
import { RUSH_START_PICKS, WAVE_COUNT, WAVE_INTRO_SECONDS, chooseSpecial, createRun, pickUpgrade, rushBossesBeaten, stepRun } from './game/run';
import { RUSH_RECORDS_KEY, addRushRecord, bestRushScore, loadRushRecords } from './game/rushrecords';
import { TouchControls } from './game/touch';
import { NO_INPUT } from './game/types';
import type { RunEvent, RunMode, RunState, ShipId, ShipInput, SpecialId } from './game/types';
import { SPECIAL_IDS } from './game/special';
import { completesSynergy } from './game/synergies';
import { stackCount } from './game/upgrades';
import { WAVES } from './game/waves';
import { Music } from './music/music';
import { BOSS_DEATH_SECONDS } from './render/effects';
import { GameView } from './render/view';
import { devArtStyle, loadArtStyle, saveArtStyle } from './render/artstyle';
import type { ArtStyle } from './render/artstyle';
import {
  Banner,
  GameOverCard,
  HowToCard,
  Hud,
  PauseCard,
  RecordsCard,
  SettingsCard,
  ShipCard,
  SpecialCard,
  TitleCard,
  UNLOCKED_GUARD_SECONDS,
  UnlockedCard,
  UnlocksCard,
  UpgradeCard,
  RUSH_HEADING,
  bossDownHeading,
  rushPickAsk,
  timeBonusLabel,
} from './ui';
import { pickReady, rushBossLabel } from './ui/format';
import { IdleFade } from './ui/idle';
import type { MenuCard, RunResult } from './ui';

// The game: the loop that steps the simulation and draws it, the input sources, sound, storage
// and the flow between screens (title, ship choice, Special choice, run, upgrade pick, pause,
// UNLOCKED moment, game over, Unlocks). The title plays an autopilot demo run behind it, silently.
// Boss Rush (unlocked by the first win) goes through the same screens, with the rush's three
// starting picks as upgrade cards before the bosses; it has its own records and is not counted
// towards the unlocks.
// What the player has unlocked (game/progress.ts) decides the ship choice, the Specials on offer
// and the upgrade pool of a real run; every real run is recorded (app/runlog.ts) and counted once
// when it ends. Music follows the screen and the run: every frame the
// director (app/director.ts) says which track, how intense, and so on, and the real run's events
// become stingers and ducks. The music attaches to the sound effects' audio context on the same
// gesture that unlocks it.

inject();
injectSpeedInsights();

/** The fixed simulation step, seconds. */
const STEP = 1 / 120;
/** Longest frame the loop will catch up on, seconds. */
const MAX_FRAME = 0.25;
/** How long a finished run plays on before its result card opens, so the last explosion shows. */
const END_DELAY = 1.2;
/** How long a beaten boss blows up for before any card opens over it: its string of bursts, then the last blast. */
const BOSS_FINALE = BOSS_DEATH_SECONDS + 0.9;
/** How long a finished demo run lingers before the next one starts, seconds. */
const DEMO_RESTART = 2;

// Page views ---------------------------------------------------------------------------------

/**
 * The URL never changes, so each screen sends its own page view; otherwise every visit is one page
 * view and Web Analytics counts it as a bounce. The page load already counted the title as '/'.
 */
let screenPath = '/';
function screenView(path: string): void {
  if (path === screenPath) return;
  screenPath = path;
  pageview({ route: path, path });
}

// Services -----------------------------------------------------------------------------------

const storage = safeStorage();
const sound = new Sound(loadSoundSettings(storage));
const music = new Music(loadMusicSettings(storage));
music.soundOn = sound.enabled;
const viewHost = document.getElementById('app')!;
// Cel-shaded unless the player picked the pixel art in Settings (dev builds: `?style=` overrides).
let view = new GameView(viewHost, devArtStyle(location.search) ?? loadArtStyle(storage));
document.documentElement.dataset.art = view.style;
/** The style being switched to, while its view loads; null when no switch is under way. */
let artPending: ArtStyle | null = null;

/**
 * Switches the art style at once, mid-run too: a view of the new style loads its models, takes
 * over the run's positions, and the old view releases its canvas. Effects in flight are dropped;
 * the run itself is untouched. The choice is saved even if the new view fails to load.
 */
async function setArtStyle(style: ArtStyle): Promise<void> {
  saveArtStyle(storage, style);
  if ((artPending ?? view.style) === style) return;
  artPending = style;
  const next = new GameView(viewHost, style);
  // Hidden while it loads, so the old view keeps drawing underneath until the swap.
  next.canvas.style.visibility = 'hidden';
  try {
    await next.load();
  } catch (error) {
    console.error(error);
    next.dispose();
    if (artPending === style) artPending = null;
    return;
  }
  // A later switch has taken over while this one loaded.
  if (artPending !== style) {
    next.dispose();
    return;
  }
  artPending = null;
  next.reset();
  next.stepped(run);
  const old = view;
  view = next;
  next.canvas.style.visibility = '';
  old.dispose();
  document.documentElement.dataset.art = style;
  layout();
}

const keyboard = new Keyboard();
const gamepad = new GamepadInput();
const touch = new TouchControls(document.body, () => view.fit.width / FIELD_WIDTH);
const controls = new Controls([keyboard, gamepad, touch]);

// Browsers only start audio from a real gesture; a touch's pointerdown isn't one, its end is.
// Asking again is harmless.
// The music plays through the same audio context; attaching again with the same context is harmless.
function unlockAudio(): void {
  sound.unlock();
  if (sound.context) music.attach(sound.context);
}
for (const type of ['keydown', 'pointerup', 'touchend', 'click']) {
  window.addEventListener(type, unlockAudio, { capture: true, passive: true });
}

function saveSound(): void {
  saveSoundSettings(storage, { enabled: sound.enabled, volume: sound.volume });
}

function saveMusic(): void {
  saveMusicSettings(storage, { enabled: music.enabled, volume: music.volume });
}

function setSoundOn(on: boolean): void {
  sound.enabled = on;
  music.soundOn = on;
  saveSound();
  hud.setMuted(!on);
  // M can be pressed with Settings open; its button would keep the old label.
  if (settingsCard.visible) settingsCard.syncSoundLabel();
}

const hud = new Hud(() => setSoundOn(!sound.enabled));
const banner = new Banner();

// Screens ------------------------------------------------------------------------------------

/** A card on the stack, with how to open it (again) and the page view it counts as. */
interface Screen {
  card: MenuCard;
  open(): void;
  path: string;
}

/** The cards in view, bottom first. Only the top one is shown and reads input. */
const stack: Screen[] = [];

function topScreen(): Screen | undefined {
  return stack[stack.length - 1];
}

/** Puts a card on top, hiding the one it covers. */
function enter(screen: Screen): void {
  topScreen()?.card.hide();
  stack.push(screen);
  screen.open();
  screenView(screen.path);
}

/** Closes the top card and shows the one under it again. */
function leave(): void {
  const closed = stack.pop();
  closed?.card.hide();
  // Keys and the d-pad move the volume sliders without a 'change' event; save as the card closes.
  if (closed === settingsScreen) {
    saveSound();
    saveMusic();
  }
  const below = topScreen();
  if (!below) return;
  below.open();
  screenView(below.path);
}

function clearStack(): void {
  for (const s of stack) s.card.hide();
  stack.length = 0;
}

// Run state ----------------------------------------------------------------------------------

/**
 * `title`: the demo plays behind the title and its menus. `special`: a real run waiting on the
 * ship or Special card (both play the title track). `playing`: a real run, including the pause
 * menu. `pick`: the upgrade card. `over`: the run is done: the UNLOCKED moment and the result card.
 */
let mode: Mode = 'title';
/** The ship the real run (or the one being set up on the ship card) flies. The demo is always the Breaker. */
let runShip: ShipId = 'breaker';
/** What kind of real run is being set up or played; the demo is always a normal run. */
let runMode: RunMode = 'normal';
let run: RunState = createRun(1);
let paused = false;
let accumulator = 0;
/** Touch drag read since the last sim step; handed to the next step that runs (see ShipInput.drag). */
let carry = 0;
/**
 * A Special press read since a `playing` step last ran; handed to the next steps until one of
 * them has used it (the wave intro ignores it), then cleared. Pressing with the meter not full
 * is simply consumed there.
 */
let specialCarry = false;
/** Events from outside the loop (a tapped upgrade), played with the next frame's. */
let pending: RunEvent[] = [];
let lostReason: 'lives' | 'invaded' | undefined;
/** Boss Rush: the time bonus of the boss just beaten, for the pick card; null when it came in over par. */
let rushBonus: number | null = null;
/** Where the finished run landed in the records, once saved; null until then. */
let savedRank: number | null = null;
let lastResult: RunResult | null = null;
/** The milestones the finished run met, for the UNLOCKED card. */
let lastMet: readonly MilestoneDef[] = [];
/** When the UNLOCKED card opened (ms), so Esc can't skip it in its first moments either. */
let unlockedAt = -Infinity;

const demo = (): boolean => mode === 'title';
/** The ship answers the player: a real run, not paused and not behind a card. */
const live = (): boolean => mode === 'playing' && !paused;

/**
 * Dev server only, for testing: `?wave=5` starts real runs at that wave (1-based), and
 * `?charged` starts them with a full Special meter. `?rush` starts a Boss Rush with everything
 * unlocked (progress is not saved), `?unlockAll` just unlocks everything, and `?rival` makes an
 * unlocked rival (the Hive Wyrm) always take its wave. Production builds drop all of them.
 */
const DEV_PARAMS = import.meta.env.DEV ? new URLSearchParams(location.search) : null;
const DEV_WAVE = Number(DEV_PARAMS?.get('wave'));
const DEV_FIRST_WAVE = Number.isFinite(DEV_WAVE) && DEV_WAVE >= 1 ? DEV_WAVE - 1 : 0;
const DEV_CHARGED = DEV_PARAMS?.has('charged') ?? false;
const DEV_RIVAL = DEV_PARAMS?.has('rival') ?? false;
/** `?unlockAll`: everything counts as unlocked this session, and progress is not saved. */
const DEV_RUSH = DEV_PARAMS?.has('rush') ?? false;
/** `?rush` also unlocks everything, so it can open straight onto a Boss Rush's ship card. */
const DEV_UNLOCK_ALL = (DEV_PARAMS?.has('unlockAll') ?? false) || DEV_RUSH;

// Unlock progress ----------------------------------------------------------------------------

let progress: Progress = DEV_UNLOCK_ALL
  ? { ...emptyProgress(), milestones: MILESTONES.map((m) => m.id) }
  : loadProgress(storage);
/** The real run being recorded for the unlocks; empty on the title and until a Special is chosen. */
const runLog = new RunLog();

/** Keeps new progress (a finished run, a restored backup); `?unlockAll` sessions never write it. */
function setProgress(next: Progress): void {
  progress = next;
  if (!DEV_UNLOCK_ALL) saveProgress(storage, next);
}

/**
 * Ends the recorded run, if one is still recorded: adds it to the progress, saves it and returns
 * the milestones it met. Every way out of a run goes through here, and the log forgets the run
 * once it has been ended, so a run counts exactly once.
 */
function settleRun(): readonly MilestoneDef[] {
  const ended = runLog.end(progress);
  if (!ended) return [];
  setProgress(ended.progress);
  return ended.met;
}

function newRun(seed: number): void {
  run = demo()
    ? createRun(seed, 1, 0)
    : createRun(seed, 1, DEV_FIRST_WAVE, {
        mode: runMode,
        ships: [runShip],
        upgrades: unlockedUpgrades(progress),
        rivals: unlockedRivals(progress),
        ...(DEV_RIVAL ? { rivalChance: 1 } : {}),
      });
  // The title demo picks its Special itself, silently; a real run waits for the Special card.
  if (demo()) chooseSpecial(run, SPECIAL_IDS[seed % SPECIAL_IDS.length]);
  accumulator = 0;
  carry = 0;
  specialCarry = false;
  lostReason = undefined;
  rushBonus = null;
  savedRank = null;
  view.reset();
  view.stepped(run);
}

function showTitle(): void {
  // Quitting during the moment before the result card still counts the run.
  if (mode !== 'title' && (run.phase === 'won' || run.phase === 'lost')) saveRun();
  // Quitting from the pause menu (or in that moment) counts the run too, with no unlock moment:
  // anything new shows on the Unlocks screen. A run already settled at its end is not counted again.
  settleRun();
  mode = 'title';
  paused = false;
  clearStack();
  banner.hide();
  hud.setVisible(false);
  newRun(Date.now());
  enter(titleScreen);
}

/**
 * Starts a real run. With more than one ship unlocked it opens on the ship card, then the Special
 * card; with only the Breaker, straight on the Special card. The wave intro begins once a Special
 * is picked. The run exists from the start (with the last ship used, which the ship pick replaces
 * if it differs), so the cards sit over a real run in its Special-choice phase.
 */
function startRun(kind: RunMode = 'normal'): void {
  // The button is dimmed while locked, but a stale click or the dev params shouldn't get past it.
  if (kind === 'bossRush' && !bossRushUnlocked(progress)) return;
  settleRun();
  clearStack();
  const ships = unlockedShips(progress);
  runShip = loadLastShip(storage, progress) ?? ships[0];
  runMode = kind;
  mode = 'special';
  paused = false;
  newRun(Date.now());
  hud.setBest(runMode === 'bossRush' ? bestRushScore(storage) : bestScore(storage));
  hud.setVisible(true);
  hud.update(run, controls.lastUsed);
  controls.holdFireUntilReleased();
  enter(ships.length > 1 ? shipScreen : specialScreen);
}

function takeShip(ship: ShipId): void {
  if (mode !== 'special' || topScreen() !== shipScreen) return;
  saveLastShip(storage, ship);
  if (ship !== runShip) {
    runShip = ship;
    newRun(Date.now());
    hud.update(run, controls.lastUsed);
  }
  controls.holdFireUntilReleased();
  enter(specialScreen);
}

function takeSpecial(special: SpecialId): void {
  if (mode !== 'special' || topScreen() !== specialScreen) return;
  pending.push(...chooseSpecial(run, special));
  // Choosing resets the meter, so the dev `?charged` fill comes after it.
  if (DEV_CHARGED) for (const p of run.players) p.specialCharge = 1;
  // A Boss Rush is not recorded for the unlocks: it plays only the bosses, so its totals and
  // milestones (waves cleared, kills, sector reached) would not mean what a normal run's do.
  if (run.mode === 'normal') runLog.start(runShip, special);
  mode = 'playing';
  // The ship card may be underneath.
  clearStack();
  controls.holdFireUntilReleased();
  screenView(playPath());
}

function pauseRun(): void {
  paused = true;
  accumulator = 0;
  carry = 0;
  specialCarry = false;
  banner.hide();
  enter(pauseScreen);
}

/** The page view of the play screen: a Boss Rush counts apart from a normal run. */
function playPath(): string {
  return run.mode === 'bossRush' ? '/rush' : '/play';
}

/** The wave whose intro announced a sector, so a resumed intro shows the same banner. */
let sectorWave = -1;

function resumeRun(): void {
  paused = false;
  accumulator = 0;
  carry = 0;
  specialCarry = false;
  clearStack();
  controls.holdFireUntilReleased();
  // The wave banner was cut short by the pause; show what is left of it.
  if (run.phase === 'waveIntro') {
    const seconds = Math.max(0.3, WAVE_INTRO_SECONDS - run.phaseTime);
    if (run.rush) banner.show(`BOSS ${rushBossLabel(run.rush.stage, run.rush.stages.length)}`, seconds);
    // A wave that opened a sector (the sim's sectorStart, which also covers a run that starts
    // mid-sector) got the sector banner, not the plain one.
    else if (run.wave !== sectorWave || !banner.sector(WAVES[run.wave].sector, seconds, run.wave + 1)) banner.show(`WAVE ${run.wave + 1}`, seconds);
  }
  screenView(playPath());
}

function openPick(): void {
  mode = 'pick';
  enter(pickScreen);
}

function takeUpgrade(index: number): void {
  if (mode !== 'pick') return;
  pending.push(...pickUpgrade(run, index));
  mode = 'playing';
  specialCarry = false;
  leave();
  controls.holdFireUntilReleased();
  screenView(playPath());
}

/**
 * Saves the finished run to the records, once: a Boss Rush to its own table (time, bosses
 * beaten), a normal run to the normal one. Returns its place in the top 10 (0 is best, -1 if it missed).
 */
function saveRun(): number {
  if (savedRank !== null) return savedRank;
  const date = new Date().toISOString();
  const won = run.phase === 'won';
  if (run.rush) {
    const { rank } = addRushRecord(storage, { score: run.score, time: run.rush.time, bosses: rushBossesBeaten(run), total: run.rush.stages.length, won, date });
    savedRank = rank;
    hud.setBest(bestRushScore(storage));
    return rank;
  }
  const { rank } = addRecord(storage, {
    score: run.score,
    wave: run.wave + 1,
    waves: WAVE_COUNT,
    bestCombo: run.bestCombo,
    won,
    date,
  });
  savedRank = rank;
  hud.setBest(bestScore(storage));
  return rank;
}

/** The run is over and its last moments have played: save it and show the result. */
function finishRun(): void {
  const rank = saveRun();
  lastResult = {
    won: run.phase === 'won',
    reason: lostReason,
    score: run.score,
    wave: run.wave + 1,
    bestCombo: run.bestCombo,
    rank,
    ...(run.rush ? { rush: { time: run.rush.time, bosses: rushBossesBeaten(run), total: run.rush.stages.length } } : {}),
  };
  mode = 'over';
  carry = 0;
  specialCarry = false;
  banner.hide();
  lastMet = settleRun();
  if (lastMet.length > 0) {
    // The UNLOCKED moment comes first; its Continue goes on to the result card.
    sound.ui('unlock');
    enter(unlockedScreen);
  } else enter(overScreen);
}

/** The UNLOCKED card is done: on to the result card. */
function continueToResult(): void {
  if (topScreen() !== unlockedScreen) return;
  clearStack();
  enter(overScreen);
}

// Cards --------------------------------------------------------------------------------------

const titleCard = new TitleCard(
  {
    start: () => startRun('normal'),
    rush: () => startRun('bossRush'),
    howToPlay: () => enter(howtoScreen),
    settings: () => enter(settingsScreen),
    records: () => enter(recordsScreen),
    unlocks: () => enter(unlocksScreen),
  },
  () => bestScore(storage),
  () => bossRushUnlocked(progress),
);
const howtoCard = new HowToCard(leave);
const settingsCard = new SettingsCard(
  {
    getSound: () => sound.enabled,
    setSound: setSoundOn,
    getVolume: () => sound.volume,
    // Applied live as the slider moves; saved when it is let go (see the 'change' listener below).
    setVolume: (volume) => {
      sound.volume = volume;
    },
    getMusic: () => music.enabled,
    setMusic: (on) => {
      music.enabled = on;
      saveMusic();
    },
    getMusicVolume: () => music.volume,
    // Saved on the slider's 'change' event and when the card closes, like the sound volume.
    setMusicVolume: (volume) => {
      music.volume = volume;
    },
    // Erases both tables (the confirm text says so): Settings has no tab to say which one.
    resetRecords: () => {
      storage.setItem(RECORDS_KEY, '[]');
      storage.setItem(RUSH_RECORDS_KEY, '[]');
      hud.setBest(0);
    },
    getArtStyle: () => artPending ?? view.style,
    setArtStyle: (style) => void setArtStyle(style),
    exportProgress: () => exportCode(progress),
    // From the pause menu the run in progress keeps its upgrade pool and record; the next run
    // uses the restored progress.
    importProgress: (code) => {
      const restored = importCode(code);
      if (!restored) return false;
      setProgress(restored);
      return true;
    },
  },
  leave,
);
document.getElementById('settings-volume')?.addEventListener('change', saveSound);
document.getElementById('settings-music-volume')?.addEventListener('change', saveMusic);
const recordsCard = new RecordsCard(
  { normal: () => loadRecords(storage), rush: () => loadRushRecords(storage), rushOpen: () => bossRushUnlocked(progress) },
  leave,
);
const pauseCard = new PauseCard({ resume: resumeRun, settings: () => enter(settingsScreen), quit: showTitle });
const unlocksCard = new UnlocksCard(() => progress, leave);
const shipCard = new ShipCard(takeShip);
const specialCard = new SpecialCard(takeSpecial);
const unlockedCard = new UnlockedCard(continueToResult);
const upgradeCard = new UpgradeCard(takeUpgrade);
// Play again starts the same kind of run again.
const overCard = new GameOverCard({ playAgain: () => startRun(run.mode), title: showTitle });

const titleScreen: Screen = { card: titleCard, open: () => titleCard.show(), path: '/' };

// The title fades away while nobody touches anything, so the demo behind it can be watched (see
// ui/idle.ts). The mouse counts as input here too. A tap that wakes it must not also press the
// button that appears under it, so the click that follows is swallowed.
const titleIdle = new IdleFade((faded) => titleCard.root.classList.toggle('is-idle', faded));
let pointerStirred = false;
let swallowClickUntil = 0;
const WAKE_CLICK_MS = 700;
for (const type of ['pointermove', 'pointerdown', 'wheel'] as const) {
  window.addEventListener(
    type,
    () => {
      pointerStirred = true;
      if (type === 'pointerdown' && titleIdle.isFaded) swallowClickUntil = performance.now() + WAKE_CLICK_MS;
    },
    { passive: true },
  );
}
window.addEventListener(
  'click',
  (e) => {
    if (performance.now() >= swallowClickUntil) return;
    swallowClickUntil = 0;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);

/** Ticks the title's idle fade. Returns true on the frame some input woke it, which the menu then doesn't see. */
function stepTitleIdle(dt: number): boolean {
  const stirred = pointerStirred;
  pointerStirred = false;
  if (mode !== 'title' || topScreen() !== titleScreen) {
    titleIdle.wake();
    return false;
  }
  return titleIdle.update(dt, stirred || controls.used());
}
const howtoScreen: Screen = { card: howtoCard, open: () => howtoCard.show(), path: '/howto' };
const settingsScreen: Screen = { card: settingsCard, open: () => settingsCard.show(), path: '/settings' };
const recordsScreen: Screen = { card: recordsCard, open: () => recordsCard.show(), path: '/records' };
const pauseScreen: Screen = { card: pauseCard, open: () => pauseCard.show(), path: '/paused' };
const unlocksScreen: Screen = { card: unlocksCard, open: () => unlocksCard.show(), path: '/unlocks' };
const shipScreen: Screen = { card: shipCard, open: () => shipCard.show(progress, loadLastShip(storage, progress)), path: '/ship' };
const specialScreen: Screen = { card: specialCard, open: () => specialCard.show(progress), path: '/special' };
const unlockedScreen: Screen = {
  card: unlockedCard,
  open: () => {
    unlockedAt = performance.now();
    unlockedCard.show(lastMet);
  },
  path: '/unlocked',
};
const pickScreen: Screen = {
  card: upgradeCard,
  open: () => {
    const player = run.players[0];
    // run.boss is only set on a boss wave, and stays until the next wave starts.
    const rush = run.rush;
    // A rush's starting picks come before its first boss (picksLeft counts the ones still to take);
    // the pick after a boss is the usual boss-down heading, with the time bonus if it came in under par.
    const starting = rush !== null && rush.picksLeft > 0;
    upgradeCard.show(run.offer, run.wave + 1, (id) => stackCount(player, id), {
      ...(starting ? { heading: RUSH_HEADING } : run.boss ? { heading: bossDownHeading(run.boss.kind) } : {}),
      ...(rush ? { ask: rushPickAsk(rush.picksLeft, RUSH_START_PICKS) } : {}),
      ...(!starting && rushBonus !== null ? { bonus: timeBonusLabel(rushBonus) } : {}),
      completes: (id) => completesSynergy(player, id),
    });
  },
  path: '/pick',
};
const overScreen: Screen = {
  card: overCard,
  open: () => {
    if (lastResult) overCard.show(lastResult);
  },
  path: '/over',
};

// Input --------------------------------------------------------------------------------------

/** Esc, P, Start or the touch pause button: backs out of a card, resumes, or pauses a live run. */
function pressPause(): void {
  const top = topScreen();
  if (!top) {
    if (live()) pauseRun();
    return;
  }
  if (top.card.dismiss()) {
    sound.ui('back');
    return;
  }
  if (top === pauseScreen) {
    sound.ui('back');
    resumeRun();
  } else if (top === howtoScreen || top === settingsScreen || top === recordsScreen || top === unlocksScreen) {
    sound.ui('back');
    leave();
  } else if (top === specialScreen) {
    // Back to the ship card if it is underneath, else out to the title. Nothing has been played yet.
    sound.ui('back');
    if (stack[stack.length - 2] === shipScreen) leave();
    else showTitle();
  } else if (top === shipScreen) {
    sound.ui('back');
    showTitle();
  } else if (top === unlockedScreen) {
    // Does what Continue does, but not in the first moments: mashing pause as the run ends mustn't skip it.
    if (pickReady(unlockedAt, performance.now(), UNLOCKED_GUARD_SECONDS)) {
      sound.ui('back');
      continueToResult();
    }
  }
  // The title, the upgrade pick and the result card have nothing to go back to.
}

function handleInput(): void {
  if (controls.pressed('mute')) setSoundOn(!sound.enabled);
  if (controls.pressed('pause')) {
    pressPause();
    return;
  }
  const top = topScreen();
  if (!top) return;
  if (controls.pressed('confirm')) sound.ui('confirm');
  else if (controls.pressed('up') || controls.pressed('down') || controls.pressed('left') || controls.pressed('right')) {
    sound.ui('move');
  }
  top.card.handle(controls);
}

// Taps and clicks on a menu button sound like a confirm. (A key press that clicks a button has
// no click count and already played its own sound.)
document.addEventListener('click', (e) => {
  if (e.detail > 0 && (e.target as Element).closest('.menu button, .menu a')) sound.ui('confirm');
});

// A hidden tab stops animating anyway; stop the run too, so it is waiting when the player comes back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && live() && !topScreen()) pauseRun();
});

// Layout -------------------------------------------------------------------------------------

function layout(): void {
  view.layout();
  hud.layout(view.fit);
  banner.layout(view.fit);
  touch.layout(view.fit);
}
window.addEventListener('resize', layout);

// The loop -----------------------------------------------------------------------------------

/** What the real run reacts to besides sound: the wave banner, rumble, the synergy toast, and why the run was lost. */
function reactTo(events: readonly RunEvent[]): void {
  // A sector's first wave gets the sector banner; its waveStart comes right after in the same
  // step and must not overwrite it. Sector 1 has no banner, so its first wave shows the plain one.
  let sectorBanner = false;
  for (const e of events) {
    if (e.type === 'sectorStart') {
      sectorWave = run.wave;
      // A rush's bosses get the "BOSS 2/3" banner (below), not a sector one.
      sectorBanner = !run.rush && banner.sector(e.sector, WAVE_INTRO_SECONDS, run.wave + 1);
    }
    else if (e.type === 'waveStart') {
      rushBonus = null;
      if (run.rush) banner.show(`BOSS ${rushBossLabel(run.rush.stage, run.rush.stages.length)}`, WAVE_INTRO_SECONDS);
      else if (!sectorBanner) banner.show(`WAVE ${e.wave + 1}`, WAVE_INTRO_SECONDS);
      sectorBanner = false;
    }
    else if (e.type === 'rushBonus') rushBonus = e.points;
    else if (e.type === 'playerHit') controls.rumble(0.8, 250);
    else if (e.type === 'shieldHit') controls.rumble(0.3, 120);
    else if (e.type === 'bossKilled') controls.rumble(1, 500);
    else if (e.type === 'specialFired') controls.rumble(0.6, 200);
    else if (e.type === 'bossPartDestroyed') controls.rumble(0.4, 150);
    else if (e.type === 'bossBeam' && e.state === 'fire') controls.rumble(0.2, 80);
    else if (e.type === 'synergyUnlocked') hud.synergyUnlocked(e.synergy);
    else if (e.type === 'lost') lostReason = e.reason;
  }
}

/** The real run's stingers and ducks. Stingers go first so an ending one finds the track still playing. */
function scoreEvents(events: readonly RunEvent[]): void {
  for (const e of events) {
    const stinger = stingerFor(e);
    if (stinger) music.stinger(stinger);
    const duck = duckFor(e);
    if (duck) music.duck(duck.seconds, duck.depth);
  }
}

/** Steers the music from the screen and the run, every frame; each call is a no-op when nothing changed. */
function conductMusic(): void {
  const state = musicState(mode, run);
  music.play(state.track);
  music.setIntensity(state.intensity);
  music.setDanger(state.danger);
  music.setBossPhase(state.bossPhase);
  music.setTimeScale(state.timeScale);
  music.setPaused(paused && mode === 'playing');
}

let last = performance.now();

function frame(now: number): void {
  requestAnimationFrame(frame);
  // rAF timestamps can be a little earlier than performance.now(), so the gap can be negative.
  const frameDt = Math.max(0, Math.min((now - last) / 1000, MAX_FRAME));
  last = now;

  controls.poll();
  // Gamepad buttons don't count as the interaction browsers need to start audio, but a key or tap
  // earlier will have; keep asking while a pad is in use.
  if (controls.lastUsed === 'gamepad' && controls.used()) unlockAudio();
  if (!stepTitleIdle(frameDt)) handleInput();
  // Special is read like any action, and only from a live run: cards never see it, so it can't
  // double as a menu button.
  if (live() && controls.pressed('special')) specialCarry = true;
  touch.setVisible(live());
  // Read exactly once per frame: reading drains the touch drag.
  const ship = controls.shipInput();
  controls.endFrame();
  if (live()) carry += ship.drag;

  const events = pending;
  pending = [];
  const idle = paused;
  if (!idle) {
    accumulator += frameDt;
    const inputs: ShipInput[] = [NO_INPUT];
    while (accumulator >= STEP) {
      if (demo()) inputs[0] = autopilot(run);
      else if (live()) {
        inputs[0] = { move: ship.move, drag: carry, fire: ship.fire, special: specialCarry };
        carry = 0;
      } else inputs[0] = NO_INPUT;
      // The wave intro ignores the press, so keep it until a playing step has had it.
      const consumes = live() && run.phase === 'playing';
      events.push(...stepRun(run, inputs, STEP));
      if (consumes) specialCarry = false;
      view.stepped(run);
      accumulator -= STEP;
    }
  }

  if (demo()) {
    if (run.phase === 'upgradePick') events.push(...pickUpgrade(run, 0));
    else if ((run.phase === 'won' || run.phase === 'lost') && run.phaseTime > DEMO_RESTART) newRun(Date.now());
  } else {
    runLog.record(events, run);
    reactTo(events);
    sound.handle(events);
    scoreEvents(events);
    if (mode === 'playing' && !paused) {
      // Boss Rush's starting picks already hold their first boss, unbeaten: those open at once.
      const bossDown = run.boss !== null && bossDefeated(run.boss);
      if (run.phase === 'upgradePick' && run.phaseTime >= (bossDown ? BOSS_FINALE : 0)) openPick();
      else if ((run.phase === 'won' || run.phase === 'lost') && run.phaseTime >= (bossDown ? BOSS_FINALE : END_DELAY)) finishRun();
    }
    hud.update(run, controls.lastUsed);
    const player = run.players[0];
    touch.setSpecial(player.special === null ? null : player.specialCharge);
  }

  // The demo behind the title has no stingers, but the title track follows the mode below.
  conductMusic();

  // Paused, the picture and its effects stand still.
  view.render(run, events, idle ? 1 : accumulator / STEP, idle ? 0 : frameDt);
}

async function start(): Promise<void> {
  await view.load();
  layout();
  hud.setMuted(!sound.enabled);
  hud.setBest(bestScore(storage));
  showTitle();
  if (DEV_RUSH) startRun('bossRush');
  last = performance.now();
  requestAnimationFrame(frame);
}

/** The models failed to load (offline, say): say so, instead of leaving a black screen. */
function showLoadError(error: unknown): void {
  console.error(error);
  const menu = document.createElement('div');
  menu.className = 'menu';
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.setAttribute('role', 'alert');
  const text = document.createElement('p');
  text.className = 'text';
  text.textContent = "Couldn't load the game. Check your connection and reload.";
  panel.append(text);
  menu.append(panel);
  document.body.append(menu);
}

start().catch(showLoadError);
