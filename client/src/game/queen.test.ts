import { describe, expect, it } from 'vitest';
import { BOSS_POINTS, bossEntering, bossHealth, createBoss, damageBossFixed, hitBoss, stepBoss } from './boss';
import type { BossStep } from './boss';
import { createPlayer } from './player';
import {
  QUEEN_COURT_XS,
  QUEEN_EGG_HATCH_SECONDS,
  QUEEN_FAN_SHOTS,
  QUEEN_PARTS,
  QUEEN_SHUFFLE_SECONDS,
  QUEEN_SINK,
  QUEEN_X_LIMIT,
  QUEEN_Y,
  eggGone,
  queenEgg,
  wingsStanding,
} from './queen';
import { createRng } from './rng';
import { chooseSpecial, createRun, stepRun } from './run';
import { stepSector4Aliens } from './sector4';
import { NO_INPUT } from './types';
import type { Alien, BossState, Box, RunEvent } from './types';
import { WAVES } from './waves';

const DT = 1 / 120;
const QUEEN_WAVE = 19;

function queen(): BossState {
  let id = 1;
  return createBoss('hiveQueen', () => id++);
}

/** A queen that has landed. */
function landed(): BossState {
  const boss = queen();
  boss.y = QUEEN_Y;
  return boss;
}

function step(boss: BossState, seconds: number, x = 0): BossStep {
  const rng = createRng(3);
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

const box = (x: number, y: number): Box => ({ x, y, halfWidth: 1, halfHeight: 3 });
const wings = (boss: BossState) => boss.parts.filter((p) => p.kind === 'wing');
const body = (boss: BossState) => boss.parts[boss.parts.length - 1];
const cutWings = (boss: BossState) => {
  for (const w of wings(boss)) w.hp = 0;
};

describe('the Hive Queen', () => {
  it('is wave 20, the last wave, in sector 4', () => {
    expect(WAVES[QUEEN_WAVE].boss).toBe('hiveQueen');
    expect(WAVES[QUEEN_WAVE].sector).toBe(4);
    expect(WAVES.length).toBe(QUEEN_WAVE + 1);
  });

  it('has two wings then her body, and descends before she can be hurt', () => {
    const boss = queen();
    expect(boss.parts.map((p) => p.kind)).toEqual(['wing', 'wing', 'core']);
    expect(boss.parts.map((p) => p.hp)).toEqual(QUEEN_PARTS.map((p) => p.hp));
    expect(bossEntering(boss)).toBe(true);
    expect(hitBoss(boss, box(-32, boss.y + 4), 1)).toBeNull();
    step(boss, 3);
    expect(boss.y).toBe(QUEEN_Y);
    expect(bossEntering(boss)).toBe(false);
  });

  it('shields her body with her wings: a shot on the body is blocked until both are cut', () => {
    const boss = landed();
    const hitWing = hitBoss(boss, box(boss.x - 32, boss.y + 4), 1);
    expect(hitWing?.part.kind).toBe('wing');
    expect(hitWing?.part.hp).toBe(QUEEN_PARTS[0].hp - 1);
    const blocked = hitBoss(boss, box(boss.x, boss.y - 10), 1);
    expect(blocked).toMatchObject({ blocked: true, destroyed: false });
    expect(blocked?.mirage).toBeUndefined();
    expect(body(boss).hp).toBe(QUEEN_PARTS[2].hp);
    cutWings(boss);
    expect(wingsStanding(boss)).toBe(false);
    const hurt = hitBoss(boss, box(boss.x, boss.y - 10), 2);
    expect(hurt).toMatchObject({ destroyed: false });
    expect(hurt?.blocked).toBeUndefined();
    expect(body(boss).hp).toBe(QUEEN_PARTS[2].hp - 2);
  });

  it('glides within her limits and fires fans of three from her wings in turn', () => {
    const boss = landed();
    const out = step(boss, 8);
    expect(Math.abs(boss.x)).toBeLessThanOrEqual(QUEEN_X_LIMIT);
    const fired = out.events.filter((e) => e.type === 'bossFired');
    expect(fired.length).toBeGreaterThan(3);
    expect(out.shots.length).toBe(fired.length * QUEEN_FAN_SHOTS);
    // Both sides fire.
    const xs = fired.map((e) => (e.type === 'bossFired' ? e.x - 0 : 0));
    expect(xs.some((x) => x < -10)).toBe(true);
    expect(xs.some((x) => x > 10)).toBe(true);
    for (const s of out.shots) expect(s.vy).toBeLessThan(0);
  });

  it('lays eggs that drift down and hatch into free Divers', () => {
    const boss = landed();
    const out = step(boss, 8);
    expect(out.launched.length).toBeGreaterThan(0);
    const egg = out.launched[0];
    expect(egg).toMatchObject({ kind: 'egg', mode: 'free', hatch: QUEEN_EGG_HATCH_SECONDS });
    expect(egg.vy).toBeLessThan(0);
    const y0 = egg.y;
    queenEgg(egg, 1);
    expect(egg.y).toBeLessThan(y0);
    expect(eggGone(egg)).toBe(false);

    // Hatching goes through sector4.ts, which hatches a free Egg into a free Diver.
    const run = createRun(1, 1, QUEEN_WAVE);
    run.aliens = [egg];
    egg.hatch = 0.05;
    const events: RunEvent[] = [];
    stepSector4Aliens(run, 0.1, events);
    expect(events.map((e) => e.type)).toEqual(['eggHatched']);
    expect(egg).toMatchObject({ kind: 'diver', mode: 'free' } satisfies Partial<Alien>);
  });

  it('splits into the mirror court once both wings are cut: three images, only the real one hurts', () => {
    const boss = landed();
    cutWings(boss);
    const out = step(boss, DT);
    expect(boss.phase).toBe(2);
    expect(out.events).toContainEqual({ type: 'bossPhase', phase: 2 });
    const shuffle = out.events.find((e) => e.type === 'queenShuffle');
    expect(shuffle).toBeDefined();
    expect([boss.x, ...boss.queenDecoys!].sort((a, b) => a - b)).toEqual([...QUEEN_COURT_XS]);
    const decoy = boss.queenDecoys![0];
    const before = body(boss).hp;
    expect(hitBoss(boss, box(decoy, boss.y - 2), 1)).toMatchObject({ blocked: true, mirage: true });
    expect(body(boss).hp).toBe(before);
    expect(hitBoss(boss, box(boss.x, boss.y - 2), 1)?.blocked).toBeUndefined();
    expect(body(boss).hp).toBe(before - 1);
  });

  it('shuffles the images every few seconds, the real one always moving', () => {
    const boss = landed();
    cutWings(boss);
    step(boss, DT);
    const out = step(boss, QUEEN_SHUFFLE_SECONDS * 6 + 0.5);
    const shuffles = out.events.filter((e) => e.type === 'queenShuffle');
    expect(shuffles).toHaveLength(6);
    let x: number | null = null;
    for (const e of shuffles) {
      if (e.type !== 'queenShuffle') continue;
      expect(e.x).not.toBe(x);
      expect([e.x, ...e.decoys].sort((a, b) => a - b)).toEqual([...QUEEN_COURT_XS]);
      x = e.x;
    }
  });

  it('merges, sinks and sprays a sweeping fan below a third of her health', () => {
    const boss = landed();
    cutWings(boss);
    step(boss, DT);
    body(boss).hp = Math.floor(body(boss).maxHp / 3);
    const out = step(boss, 4);
    expect(boss.phase).toBe(3);
    expect(boss.queenDecoys).toEqual([]);
    expect(out.events).toContainEqual({ type: 'queenShuffle', x: expect.any(Number), decoys: [] });
    expect(boss.y).toBeCloseTo(QUEEN_Y - QUEEN_SINK, 6);
    const angles = out.shots.map((s) => Math.atan2(s.vy, s.vx));
    expect(angles.length).toBeGreaterThan(15);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(1.5);
  });

  it('takes a Pulse Bomb on the wings first, and counts the wings on the boss bar', () => {
    const boss = landed();
    expect(bossHealth(boss)).toBe(1);
    const hits = damageBossFixed(boss, 20);
    expect(hits.map((h) => h.part.kind)).toEqual(['wing', 'wing']);
    expect(bossHealth(boss)).toBeLessThan(1);
    expect(bossHealth(boss)).toBeGreaterThan(0.8);
    expect(BOSS_POINTS.wing).toBeGreaterThan(0);
  });

  it('can be shot down in a run: wings, the court, the merge, bossKilled and the win', () => {
    const run = createRun(3, 1, QUEEN_WAVE);
    chooseSpecial(run, 'pulseBomb');
    run.players[0].lives = 99;
    for (const p of run.boss!.parts) p.hp = p.maxHp = p.kind === 'wing' ? 3 : 30;
    const events: RunEvent[] = [];
    // Chase the real queen (never a false image), firing.
    for (let n = 0; run.phase !== 'won' && run.phase !== 'lost' && n < 120 * 180; n++) {
      const boss = run.boss;
      const ship = run.players[0];
      let target = boss ? boss.x : 0;
      if (boss && wingsStanding(boss)) {
        const w = boss.parts.find((p) => p.kind === 'wing' && p.hp > 0)!;
        target = boss.x + w.dx;
      }
      events.push(...stepRun(run, [{ ...NO_INPUT, fire: true, move: Math.max(-1, Math.min(1, (target - ship.x) / 6)) }], DT));
    }
    expect(run.phase).toBe('won');
    expect(events.filter((e) => e.type === 'bossPartDestroyed' && e.part === 'wing')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'bossPhase')).toEqual([2, 3].map((phase) => ({ type: 'bossPhase', phase })));
    expect(events.filter((e) => e.type === 'bossKilled')).toEqual([expect.objectContaining({ kind: 'hiveQueen', points: BOSS_POINTS.core })]);
    expect(events.at(-1)).toEqual({ type: 'won' });
  });
});
