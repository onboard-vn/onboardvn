import type { PlayImportStatusDto } from '@onboard/shared';

const AUTO_SYNC_AFTER_MS = 24 * 60 * 60 * 1000;

/** Only accounts that already synced once by hand are refreshed automatically. */
export const isBggSyncDue = ({ bgg }: PlayImportStatusDto, now = Date.now()) =>
  bgg.available &&
  !!bgg.username &&
  bgg.status === 'idle' &&
  bgg.lastSyncedAt !== null &&
  now - Date.parse(bgg.lastSyncedAt) > AUTO_SYNC_AFTER_MS;
