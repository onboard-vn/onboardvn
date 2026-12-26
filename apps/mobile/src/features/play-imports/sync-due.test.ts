import type { PlayImportStatusDto } from '@onboard/shared';
import { describe, expect, it } from 'vitest';
import { isBggSyncDue } from './sync-due';

const now = Date.parse('2026-03-02T12:00:00Z');
const status = (bgg: Partial<PlayImportStatusDto['bgg']>): PlayImportStatusDto => ({
  bgstats: { plays: 0 },
  bgg: {
    available: true,
    username: 'long',
    plays: 1,
    status: 'idle',
    lastSyncedAt: '2026-03-01T11:00:00Z',
    error: null,
    ...bgg,
  },
});

describe('isBggSyncDue', () => {
  it('refreshes a day after the last sync', () => {
    expect(isBggSyncDue(status({}), now)).toBe(true);
    expect(isBggSyncDue(status({ lastSyncedAt: '2026-03-02T11:00:00Z' }), now)).toBe(false);
  });

  it('never starts the first sync, a failed one, or one without a username', () => {
    expect(isBggSyncDue(status({ lastSyncedAt: null }), now)).toBe(false);
    expect(isBggSyncDue(status({ status: 'failed' }), now)).toBe(false);
    expect(isBggSyncDue(status({ username: null }), now)).toBe(false);
    expect(isBggSyncDue(status({ available: false }), now)).toBe(false);
  });
});
