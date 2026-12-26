import {
  PLAY_IMPORT_CHUNK,
  type ImportedPlay,
  type PlayImportSource,
  type PlayImportStatusDto,
} from '@onboard/shared';
import { api } from '../../api/client';

const POLL_MS = 3_000;

export const getImportStatus = (signal?: AbortSignal) =>
  api<PlayImportStatusDto>('/me/play-imports', signal ? { signal } : {});

export const startBggSync = () =>
  api<PlayImportStatusDto>('/me/play-imports/bgg/sync', { method: 'POST' });

export const deleteImports = (source: PlayImportSource) =>
  api<void>(`/me/play-imports/${source}`, { method: 'DELETE' });

export async function importBgStats(plays: ImportedPlay[]): Promise<void> {
  for (let start = 0; start < plays.length; start += PLAY_IMPORT_CHUNK) {
    await api('/me/play-imports/bgstats', {
      method: 'POST',
      body: { plays: plays.slice(start, start + PLAY_IMPORT_CHUNK) },
    });
  }
}

export async function waitForBggSync(signal: AbortSignal): Promise<PlayImportStatusDto> {
  for (;;) {
    const status = await getImportStatus(signal);
    if (status.bgg.status !== 'running') return status;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    signal.throwIfAborted();
  }
}
