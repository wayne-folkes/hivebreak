import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { FIELD_WIDTH } from '../game/playfield';
import { snapOut } from './cel';
import { FocusLines, SpeedLines, wordX } from './comic';

const shown = (scene: Scene) => scene.children.filter((o) => o.visible).length;

describe('comic boss effects', () => {
  it('keeps a word on the field, and centres one too wide for it', () => {
    expect(wordX(10, 60)).toBe(10);
    expect(wordX(85, 60) + 30).toBeLessThan(FIELD_WIDTH / 2);
    expect(wordX(-85, 60) - 30).toBeGreaterThan(-FIELD_WIDTH / 2);
    expect(wordX(50, FIELD_WIDTH + 20)).toBeCloseTo(0);
  });

  it('holds an effect at full size, then shrinks it to nothing', () => {
    expect(snapOut(0.5)).toBe(1);
    expect(snapOut(0.9)).toBeLessThan(1);
    expect(snapOut(1)).toBe(0);
  });

  it('leaves speed lines behind something fast, and none behind something slow or stopped', () => {
    const scene = new Scene();
    const lines = new SpeedLines(scene);
    lines.trail(0, 0, 0, 0, 0.1);
    lines.trail(0, 0, 0, -40, 0.1);
    expect(shown(scene)).toBe(0);
    lines.trail(0, 0, 0, -400, 0.05);
    expect(shown(scene)).toBeGreaterThan(1);
    // Diving straight down, they hang above the head.
    for (const o of scene.children) if (o.visible) expect(o.position.y).toBeGreaterThanOrEqual(0);
    lines.update(1);
    expect(shown(scene)).toBe(0);
  });

  it('shows the focus lines for a moment, and hides them on a reset', () => {
    const scene = new Scene();
    const focus = new FocusLines(scene);
    focus.start(0, 80);
    focus.update(0.1);
    expect(shown(scene)).toBe(1);
    focus.update(1);
    expect(shown(scene)).toBe(0);
    focus.start(0, 80);
    focus.clear();
    expect(shown(scene)).toBe(0);
  });
});
