import { describe, expect, it } from 'vitest';
import { BOSS_POINTS, bossEntering, bossHealth, createBoss, damageBossFixed, hitBoss, partBox, stepBoss } from './boss';
import type { BossStep } from './boss';
import { createBunkers } from './bunkers';
import { SHIP_Y, createPlayer } from './player';
import { createRng } from './rng';
import { RIVAL_CHANCE, RIVAL_WAVE, bossOf, chooseSpecial, createRun, stepRun } from './run';
import { NO_INPUT } from './types';
import type { BossState, Box, RunEvent } from './types';
import { WAVES } from './waves';
import {
  WYRM_COILS,
  WYRM_DIVE_Y,
  WYRM_HP,
  WYRM_MARK_SECONDS,
  WYRM_SPACING,
  WYRM_Y,
  WYRM_AX,
  WYRM_AY,
} from './wyrm';

const DT = 1 / 120;

function wyrm(): BossState {
  let id = 1;
  return createBoss('hiveWyrm', () => id++);
}

/** Steps the boss on its own for `seconds`, the ship at `x`; collects what it does. */
function step(boss: BossState, seconds: number, x = 0, seed = 3): BossStep {
  const rng = createRng(seed);
  let id = 1000;
  const all: BossStep = { launched: [], shots: [], events: [], shattered: [] };
  const players = [createPlayer(0, x)];
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    const out = stepBoss(boss, { players, rng, dt: DT, newId: () => id++ });
    all.launched.push(...out.launched);
    all.shots.push(...out.shots);
    all.events.push(...out.events);
  }
  return all;
}

/** A Wyrm that has come down and run its course a while, so the body trails out behind the head. */
function landed(): BossState {
  const boss = wyrm();
  step(boss, 6);
  expect(bossEntering(boss)).toBe(false);
  return boss;
}

const head = (boss: BossState) => boss.parts[boss.parts.length - 1];
const coils = (boss: BossState) => boss.parts.filter((p) => p.kind === 'coil');
const shotAt = (x: number, y: number): Box => ({ x, y, halfWidth: 1, halfHeight: 3 });

describe('the Hive Wyrm', () => {
  it('is a head and eight coils, coming down from above before it can be hurt', () => {
    const boss = wyrm();
    expect(boss.parts.map((p) => p.kind)).toEqual([...Array(WYRM_COILS).fill('coil'), 'core']);
    expect(head(boss).hp).toBe(WYRM_HP);
    expect(bossEntering(boss)).toBe(true);
    expect(hitBoss(boss, shotAt(boss.x, boss.y), 1)).toBeNull();
    expect(bossHealth(boss)).toBe(1);
  });

  it('snakes a figure eight with its coils strung out behind it along the path', () => {
    const boss = landed();
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 12; i++) {
      step(boss, 1);
      xs.push(boss.x);
      ys.push(boss.y);
      expect(Math.abs(boss.x)).toBeLessThanOrEqual(WYRM_AX + 1e-6);
      expect(Math.abs(boss.y - WYRM_Y)).toBeLessThanOrEqual(WYRM_AY + 1e-6);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(WYRM_AX);
    // Neighbours along the body are about WYRM_SPACING apart (never further: they follow a trail).
    let prev = { x: boss.x, y: boss.y };
    for (const c of coils(boss)) {
      const at = { x: boss.x + c.dx, y: boss.y + c.dy };
      const d = Math.hypot(at.x - prev.x, at.y - prev.y);
      expect(d).toBeLessThanOrEqual(WYRM_SPACING + 1e-6);
      expect(d).toBeGreaterThan(WYRM_SPACING * 0.6);
      prev = at;
    }
  });

  it('closes up its line when a coil is shot off', () => {
    const boss = landed();
    const [first, second] = coils(boss);
    first.hp = 0;
    step(boss, DT);
    const d = Math.hypot(second.dx, second.dy);
    expect(d).toBeLessThanOrEqual(WYRM_SPACING + 1e-6);
    expect(d).toBeGreaterThan(WYRM_SPACING * 0.6);
  });

  it('takes a shot on the lowest part it touches; the head is never shielded', () => {
    const boss = landed();
    const hitHead = hitBoss(boss, shotAt(boss.x, boss.y), 5);
    expect(hitHead?.part.kind).toBe('core');
    expect(hitHead?.blocked).toBeUndefined();
    expect(head(boss).hp).toBe(WYRM_HP - 5);
    const c = coils(boss)[3];
    const box = partBox(boss, c);
    const hitCoil = hitBoss(boss, shotAt(box.x, box.y), 100);
    expect(hitCoil).toMatchObject({ destroyed: true });
    expect(bossHealth(boss)).toBeLessThan(1);
  });

  it('only snakes and shoots in phase 1: no dives', () => {
    const boss = landed();
    const out = step(boss, 10);
    expect(boss.phase).toBe(1);
    expect(out.events.some((e) => e.type === 'wyrmDive')).toBe(false);
    const fired = out.events.filter((e) => e.type === 'bossFired');
    expect(fired.length).toBeGreaterThan(3);
    expect(out.shots).toHaveLength(fired.length);
    for (const s of out.shots) expect(s.vy).toBeLessThan(0);
  });

  it('dives at the ship below half health: marks the spot, swoops to the ships row and back up', () => {
    const boss = landed();
    head(boss).hp = WYRM_HP / 2;
    const shipX = 30;
    const out = step(boss, 0.2, shipX);
    expect(boss.phase).toBe(2);
    expect(out.events).toContainEqual({ type: 'bossPhase', phase: 2 });
    // The first dive comes soon after; its mark names the ship's spot.
    let lowest = boss.y;
    const all: RunEvent[] = [...out.events];
    for (let t = 0; t < 6; t += DT) {
      all.push(...step(boss, DT, shipX).events);
      lowest = Math.min(lowest, boss.y);
    }
    const mark = all.find((e) => e.type === 'wyrmDive' && e.state === 'mark');
    expect(mark).toMatchObject({ x: shipX, y: SHIP_Y });
    expect(all.some((e) => e.type === 'wyrmDive' && e.state === 'strike')).toBe(true);
    expect(lowest).toBeCloseTo(WYRM_DIVE_Y, 0);
    expect(WYRM_MARK_SECONDS).toBeGreaterThan(0.5); // time to get out of the way
  });

  it('fires spreads of three below a quarter of its health', () => {
    const boss = landed();
    head(boss).hp = WYRM_HP / 4;
    const out = step(boss, 6);
    expect(boss.phase).toBe(3);
    const fired = out.events.filter((e) => e.type === 'bossFired').length;
    expect(fired).toBeGreaterThan(0);
    expect(out.shots).toHaveLength(fired * 3);
  });

  it('takes a Pulse Bomb on its coils first', () => {
    const boss = landed();
    const hits = damageBossFixed(boss, 20);
    expect(hits.length).toBe(WYRM_COILS);
    expect(hits.every((h) => h.part.kind === 'coil')).toBe(true);
    expect(head(boss).hp).toBe(WYRM_HP);
    expect(BOSS_POINTS.coil).toBeGreaterThan(0);
  });
});

describe('the Hive Wyrm as a rival', () => {
  it("takes the Hive Mind's wave only when unlocked, about half the time", () => {
    expect(WAVES[RIVAL_WAVE].boss).toBe('hiveMind');
    let taken = 0;
    for (let seed = 1; seed <= 200; seed++) {
      expect(createRun(seed).rival).toBeNull();
      const run = createRun(seed, 1, 0, { rivals: ['hiveWyrm'] });
      if (run.rival) {
        taken++;
        expect(run.rival).toEqual({ wave: RIVAL_WAVE, boss: 'hiveWyrm' });
        expect(bossOf(run, RIVAL_WAVE)).toBe('hiveWyrm');
      } else expect(bossOf(run, RIVAL_WAVE)).toBe('hiveMind');
      // Every other wave keeps its own boss (or none).
      expect(bossOf(run, 4)).toBe('broodMother');
      expect(bossOf(run, 5)).toBeUndefined();
    }
    expect(RIVAL_CHANCE).toBe(0.5);
    expect(taken).toBeGreaterThan(70);
    expect(taken).toBeLessThan(130);
  });

  it("doesn't disturb the run's own randomness, and is the same for the same seed", () => {
    const plain = createRun(42);
    const rival = createRun(42, 1, 0, { rivals: ['hiveWyrm'] });
    expect(rival.rng.next()).toBe(plain.rng.next());
    expect(createRun(42, 1, 0, { rivals: ['hiveWyrm'] }).rival).toEqual(rival.rival);
    expect(createRun(42, 1, 0, { mode: 'bossRush', rivals: ['hiveWyrm'] }).rival).toBeNull();
  });

  it('meets the ship at its wave in place of the Hive Mind', () => {
    const run = createRun(5, 1, RIVAL_WAVE, { rivals: ['hiveWyrm'], rivalChance: 1 });
    expect(run.boss?.kind).toBe('hiveWyrm');
    expect(createRun(5, 1, RIVAL_WAVE, { rivals: ['hiveWyrm'], rivalChance: 0 }).boss?.kind).toBe('hiveMind');
  });

  it('chews the bunkers its body passes through and hurts a ship it touches', () => {
    const run = createRun(5, 1, RIVAL_WAVE, { rivals: ['hiveWyrm'], rivalChance: 1 });
    chooseSpecial(run, 'pulseBomb');
    run.phase = 'playing';
    const boss = run.boss!;
    boss.y = WYRM_Y;
    // Lay a bunker under the head, and put the ship there too.
    run.bunkers = createBunkers(() => run.nextId++);
    const bunker = run.bunkers[0];
    const solid = (b: typeof bunker) => b.mask.reduce((n, c) => n + c, 0);
    const before = solid(bunker);
    boss.x = bunker.x;
    boss.y = bunker.y;
    boss.stun = 10; // holds it in place for the test
    stepRun(run, [NO_INPUT], DT);
    expect(solid(bunker)).toBeLessThan(before);

    const ship = run.players[0];
    ship.shield = 0;
    ship.invulnerable = 0;
    const lives = ship.lives;
    boss.x = ship.x;
    boss.y = SHIP_Y;
    const events = stepRun(run, [NO_INPUT], DT);
    expect(events).toContainEqual({ type: 'playerHit', playerId: 0, livesLeft: lives - 1 });
  });

  it('can be shot down in a run: phases, bossKilled and on to the next wave', () => {
    const run = createRun(3, 1, RIVAL_WAVE, { rivals: ['hiveWyrm'], rivalChance: 1 });
    chooseSpecial(run, 'pulseBomb');
    run.players[0].lives = 99;
    for (const p of run.boss!.parts) p.hp = p.maxHp = p.kind === 'coil' ? 2 : 40;
    const events: RunEvent[] = [];
    for (let n = 0; run.phase !== 'upgradePick' && run.phase !== 'lost' && n < 120 * 180; n++) {
      const boss = run.boss;
      const ship = run.players[0];
      const target = boss ? boss.x : 0;
      events.push(...stepRun(run, [{ ...NO_INPUT, fire: true, move: Math.max(-1, Math.min(1, (target - ship.x) / 6)) }], DT));
    }
    expect(run.phase).toBe('upgradePick');
    expect(events.filter((e) => e.type === 'bossPhase')).toEqual([2, 3].map((phase) => ({ type: 'bossPhase', phase })));
    expect(events.filter((e) => e.type === 'bossKilled')).toEqual([expect.objectContaining({ kind: 'hiveWyrm', points: BOSS_POINTS.core })]);
  });
});
