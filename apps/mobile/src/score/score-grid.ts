import type { RawValue, ScoreCategory, ScoreTemplate } from '@onboard/shared';
import {
  categoryApplies,
  isRankable,
  isRoundsGame,
  visibleCategories,
  type Player,
  type SheetState,
  type Summary,
} from './model';

const WHOLE_TABLE_INPUTS = new Set(['acquire-1963', 'critter-kitchen']);

export const EMPTY_CELL = '–';

export function shownPlayers(sheet: { state: SheetState; focusId?: string | null }): Player[] {
  const focused = sheet.state.players.filter((player) => player.id === sheet.focusId);
  return focused.length ? focused : sheet.state.players;
}

export function supportsPlayerEntry(template: ScoreTemplate, state: SheetState): boolean {
  return (
    state.players.length > 0 &&
    !(state.mode === 'quick' && isRankable(template)) &&
    !isRoundsGame(template) &&
    !WHOLE_TABLE_INPUTS.has(template.slug) &&
    visibleCategories(template, state).some((category) => category.scope !== 'team')
  );
}

export function gridCategories(template: ScoreTemplate, state: SheetState): ScoreCategory[] {
  return visibleCategories(template, state).filter((category) => category.scope !== 'team');
}

function rawText(raw: RawValue): string {
  if (typeof raw === 'number') return String(raw);
  if (typeof raw === 'boolean') return raw ? '✓' : '✗';
  return (Array.isArray(raw) ? raw : Object.values(raw)).join(' · ') || EMPTY_CELL;
}

/** Missing entries stay visibly different from an entered zero. */
export function gridCell(
  category: ScoreCategory,
  player: Player,
  state: SheetState,
  summary: Summary,
): string {
  if (!categoryApplies(category, player.id, summary, state.players.length)) return '';
  const points = summary.result?.players.find((row) => row.id === player.id)?.categories[
    category.key
  ];
  if (category.input === 'derived') return points === undefined ? EMPTY_CELL : String(points);
  const raw = state.values[player.id]?.[category.key];
  if (raw === undefined) return EMPTY_CELL;
  if (category.input === 'bool' || category.input === 'exclusive')
    return raw === true || (typeof raw === 'number' && raw !== 0) ? '✓' : '✗';
  return category.countsToTotal && points !== undefined ? String(points) : rawText(raw);
}

export function nextPlayer(players: Player[], currentId: string | null): Player | null {
  const index = players.findIndex((player) => player.id === currentId);
  return index < 0 ? null : (players[index + 1] ?? null);
}
