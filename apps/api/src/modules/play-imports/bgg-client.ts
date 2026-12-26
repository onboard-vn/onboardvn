import { importedPlaySchema, type ImportedPlay } from '@onboard/shared';
import { XMLParser } from 'fast-xml-parser';
import { env } from '../../lib/env.js';

const BASE_URL = 'https://boardgamegeek.com/xmlapi2';
const TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 4;
const RETRY_DELAY_MS = 5_000;

export type BggErrorCode = 'USER_NOT_FOUND' | 'UNAUTHORIZED' | 'UNAVAILABLE';

export class BggError extends Error {
  constructor(readonly code: BggErrorCode) {
    super(code);
  }
}

export interface BggPlaysPage {
  plays: ImportedPlay[];
  /** Number of play entries on this page, including ones that were skipped. */
  received: number;
  total: number;
}

export interface BggPlaysSource {
  fetchPlays(username: string, page: number, minDate?: string): Promise<BggPlaysPage>;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  parseTagValue: false,
  htmlEntities: true,
  isArray: (name) => name === 'play' || name === 'player',
});

type Attributes = Record<string, string | undefined>;
interface PlayNode {
  id?: string;
  date?: string;
  quantity?: string;
  length?: string;
  incomplete?: string;
  location?: string;
  item?: Attributes;
  players?: { player?: Attributes[] } | string;
}

const positiveInt = (value: string | undefined) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

function toImportedPlay(node: PlayNode, username: string): ImportedPlay | null {
  const { item } = node;
  const players = typeof node.players === 'object' ? (node.players.player ?? []) : [];
  if (node.incomplete === '1' || !node.date) return null;
  const quantity = positiveInt(node.quantity) ?? 1;
  const length = positiveInt(node.length);
  const parsed = importedPlaySchema.safeParse({
    sourcePlayId: node.id,
    bggPlayId: positiveInt(node.id),
    gameName: item?.name,
    gameBggId: positiveInt(item?.objectid),
    releaseYear: null,
    playedAt: `${node.date}T12:00:00+07:00`,
    durationMinutes: length ? Math.max(1, Math.round(length / quantity)) : null,
    quantity,
    location: node.location?.trim() || null,
    players: players.flatMap((player) => {
      const name = player.name?.trim() || player.username?.trim();
      if (!name) return [];
      return {
        name,
        isMe: player.username?.toLowerCase() === username.toLowerCase(),
        score: player.score?.trim() || null,
        winner: player.win === '1',
      };
    }),
  });
  return parsed.success ? parsed.data : null;
}

export function parsePlaysXml(xml: string, username: string): BggPlaysPage {
  const root = (parser.parse(xml) as { plays?: { total?: string; play?: PlayNode[] } | string })
    .plays;
  if (root === undefined)
    throw new BggError(/invalid object or user/i.test(xml) ? 'USER_NOT_FOUND' : 'UNAVAILABLE');
  const nodes = typeof root === 'string' ? [] : (root.play ?? []);
  return {
    plays: nodes.flatMap((node) => toImportedPlay(node, username) ?? []),
    received: nodes.length,
    total: typeof root === 'string' ? 0 : Number(root.total ?? 0),
  };
}

export class BggClient implements BggPlaysSource {
  constructor(
    private readonly token: string,
    private readonly retryDelayMs = RETRY_DELAY_MS,
  ) {}

  async fetchPlays(username: string, page: number, minDate?: string): Promise<BggPlaysPage> {
    const query = new URLSearchParams({ username, page: String(page) });
    if (minDate) query.set('mindate', minDate);
    return parsePlaysXml(await this.request(`/plays?${query.toString()}`), username);
  }

  private async request(path: string): Promise<string> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const res = await fetch(`${BASE_URL}${path}`, {
        headers: { authorization: `Bearer ${this.token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch(() => null);
      if (res?.status === 200) return res.text();
      if (res?.status === 401 || res?.status === 403) throw new BggError('UNAUTHORIZED');
      if (res?.status === 404) throw new BggError('USER_NOT_FOUND');
      if (attempt < MAX_ATTEMPTS)
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
    }
    throw new BggError('UNAVAILABLE');
  }
}

export function createBggClientFromEnv(): BggPlaysSource | undefined {
  return env.BGG_API_TOKEN ? new BggClient(env.BGG_API_TOKEN) : undefined;
}
