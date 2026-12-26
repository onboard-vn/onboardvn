import { scoreTemplateSchema, type ScoreCategory } from '@onboard/shared';
import { describe, expect, it } from 'vitest';
import wingspanJson from '../../../../data/staging/score-templates/wingspan.json';
import { initialState, summarize, type Player } from './model';
import {
  EMPTY_CELL,
  gridCategories,
  gridCell,
  nextPlayer,
  shownPlayers,
  supportsPlayerEntry,
} from './score-grid';
import { scoreTemplates } from './templates';

const players: Player[] = [
  { id: 'a', name: 'An' },
  { id: 'b', name: 'Bình' },
];
const wingspan = scoreTemplateSchema.parse(wingspanJson);
const stateWith = (values: Record<string, Record<string, number>>) => ({
  ...initialState(players),
  values,
});

describe('shownPlayers', () => {
  const state = initialState(players);
  it('narrows to the focused player', () => {
    expect(shownPlayers({ state, focusId: 'b' }).map((p) => p.id)).toEqual(['b']);
  });
  it('shows everyone without focus or when the focused player has left', () => {
    expect(shownPlayers({ state })).toHaveLength(2);
    expect(shownPlayers({ state, focusId: 'gone' })).toHaveLength(2);
  });
});

describe('gridCell', () => {
  const category = gridCategories(wingspan, initialState(players)).find(
    (c) => c.input !== 'derived' && c.countsToTotal,
  )!;
  it('distinguishes a missing entry from an entered zero', () => {
    const state = stateWith({ a: { [category.key]: 0 } });
    const summary = summarize(wingspan, state);
    expect(gridCell(category, players[0]!, state, summary)).toBe('0');
    expect(gridCell(category, players[1]!, state, summary)).toBe(EMPTY_CELL);
  });
  it('shows points rather than the raw quantity', () => {
    const state = stateWith({ a: { [category.key]: 3 } });
    const summary = {
      ...summarize(wingspan, state),
      result: { players: [{ id: 'a', categories: { [category.key]: 15 } }] },
    } as unknown as ReturnType<typeof summarize>;
    expect(gridCell(category, players[0]!, state, summary)).toBe('15');
    const tiebreak = { ...category, countsToTotal: false } as ScoreCategory;
    expect(gridCell(tiebreak, players[0]!, state, summary)).toBe('3');
  });
});

describe('supportsPlayerEntry', () => {
  it('covers end-game category sheets once somebody is seated', () => {
    expect(supportsPlayerEntry(wingspan, initialState(players))).toBe(true);
    expect(supportsPlayerEntry(wingspan, initialState([]))).toBe(false);
    expect(supportsPlayerEntry(wingspan, { ...initialState(players), mode: 'quick' })).toBe(false);
  });
  it('leaves whole-table and round-based inputs alone', () => {
    expect(supportsPlayerEntry(scoreTemplates['acquire-1963']!, initialState(players))).toBe(false);
    expect(supportsPlayerEntry(scoreTemplates['flip-7']!, initialState(players))).toBe(false);
  });
});

it('walks players in seat order and stops after the last one', () => {
  expect(nextPlayer(players, 'a')?.id).toBe('b');
  expect(nextPlayer(players, 'b')).toBeNull();
  expect(nextPlayer(players, null)).toBeNull();
});
