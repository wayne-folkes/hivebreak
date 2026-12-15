import { describe, expect, it } from 'vitest';
import { SETTINGS_KEY, loadSoundSettings, saveSoundSettings } from '../game/audio';
import type { StorageLike } from '../game/records';
import { ART_STYLES, ART_STYLE_NAMES, DEFAULT_ART_STYLE, devArtStyle, isArtStyle, loadArtStyle, saveArtStyle } from './artstyle';

function memory(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('art style setting', () => {
  it('defaults to cel-shaded', () => {
    expect(DEFAULT_ART_STYLE).toBe('cel');
    expect(loadArtStyle(memory())).toBe('cel');
  });

  it('round-trips each style', () => {
    for (const style of ART_STYLES) {
      const storage = memory();
      saveArtStyle(storage, style);
      expect(loadArtStyle(storage)).toBe(style);
    }
  });

  it('falls back to the default for corrupt or unknown values', () => {
    expect(loadArtStyle(memory({ [SETTINGS_KEY]: 'not json' }))).toBe('cel');
    expect(loadArtStyle(memory({ [SETTINGS_KEY]: JSON.stringify({ art: 'neon' }) }))).toBe('cel');
    expect(loadArtStyle(memory({ [SETTINGS_KEY]: JSON.stringify([1, 2]) }))).toBe('cel');
  });

  it('keeps the sound settings when saved, and is kept when they are', () => {
    const storage = memory();
    saveSoundSettings(storage, { enabled: false, volume: 0.3 });
    saveArtStyle(storage, 'pixel');
    expect(loadSoundSettings(storage)).toEqual({ enabled: false, volume: 0.3 });
    saveSoundSettings(storage, { enabled: true, volume: 0.5 });
    expect(loadArtStyle(storage)).toBe('pixel');
  });

  it('survives storage that throws', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadArtStyle(broken)).toBe('cel');
    expect(() => saveArtStyle(broken, 'pixel')).not.toThrow();
  });

  it('names every style and recognises only real ones', () => {
    for (const style of ART_STYLES) expect(ART_STYLE_NAMES[style]).toBeTruthy();
    expect(isArtStyle('pixel')).toBe(true);
    expect(isArtStyle('paint')).toBe(false);
    expect(isArtStyle(undefined)).toBe(false);
  });

  it('reads a ?style= override in dev builds', () => {
    // Vitest runs with import.meta.env.DEV true.
    expect(devArtStyle('?style=pixel')).toBe('pixel');
    expect(devArtStyle('?style=lowpoly')).toBeNull();
    expect(devArtStyle('')).toBeNull();
  });
});
