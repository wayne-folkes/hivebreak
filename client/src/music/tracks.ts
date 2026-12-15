import type { Song, Stinger, StingerId, TrackId } from './song';
import { boss } from './tracks/boss';
import { heart } from './tracks/heart';
import { sector1 } from './tracks/sector1';
import { sector2 } from './tracks/sector2';
import { sector3 } from './tracks/sector3';
import { sector4 } from './tracks/sector4';
import { queen } from './tracks/queen';
import { STINGERS as stingers } from './tracks/stingers';
import { title } from './tracks/title';

// The soundtrack: eight songs and four stingers, written as data in tracks/. See song.ts for the
// format and pattern.ts for the pattern grammar; open /music.html in dev to audition them.

export const TRACKS: Record<TrackId, Song> = { title, sector1, sector2, sector3, sector4, boss, heart, queen };

export const STINGERS: Record<StingerId, Stinger> = stingers;
