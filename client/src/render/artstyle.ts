import { SETTINGS_KEY } from '../game/audio';
import type { StorageLike } from '../game/records';

// Which art style the game is drawn in. Cel-shaded is the default; the pixel-art look is the
// original one, kept as a choice in Settings. Saved under the settings key beside the sound and
// music settings, as `art`.

export type ArtStyle = 'cel' | 'pixel';

export const ART_STYLES: readonly ArtStyle[] = ['cel', 'pixel'];
export const DEFAULT_ART_STYLE: ArtStyle = 'cel';

/** The name Settings shows for each style. */
export const ART_STYLE_NAMES: Record<ArtStyle, string> = { cel: 'Cel-shaded', pixel: 'Pixel art' };

export function isArtStyle(value: unknown): value is ArtStyle {
  return typeof value === 'string' && (ART_STYLES as readonly string[]).includes(value);
}

function readSettings(storage: StorageLike): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SETTINGS_KEY) ?? 'null');
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The saved art style; missing, corrupt or unknown values give the default. */
export function loadArtStyle(storage: StorageLike): ArtStyle {
  const art = readSettings(storage).art;
  return isArtStyle(art) ? art : DEFAULT_ART_STYLE;
}

/** Saves the art style, keeping the other settings already under the key. */
export function saveArtStyle(storage: StorageLike, style: ArtStyle): void {
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(storage), art: style }));
  } catch {
    // Full or blocked: the style still applies for this visit.
  }
}

/** Dev builds only: `?style=pixel|cel` in the URL overrides the saved style (for screenshots). */
export function devArtStyle(search: string): ArtStyle | null {
  if (!import.meta.env.DEV) return null;
  const asked = new URLSearchParams(search).get('style');
  return isArtStyle(asked) ? asked : null;
}
