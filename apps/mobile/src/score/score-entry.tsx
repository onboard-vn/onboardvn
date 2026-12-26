import type { ScoreCategory } from '@onboard/shared';
import { useState, type RefObject } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppPreferences } from '../ui/preferences';
import { Button, Card, Heading, Hint, Segmented } from '../ui/primitives';
import { colors, themeStyles } from '../ui/theme';
import { CategoryCard, GenericCategories } from './generic-categories';
import { GuidedCategory, guideMatches } from './guided-score-input';
import { scoreLocale, scorePlayerName, scoreText, templateScoreText } from './localization';
import { isRankable, type SummaryRow } from './model';
import { customInputSlugs, gameGuides, scoreInputRegistry } from './registry';
import {
  EMPTY_CELL,
  gridCategories,
  gridCell,
  nextPlayer,
  supportsPlayerEntry,
} from './score-grid';
import type { SheetApi } from './use-sheet';

type EntryView = 'player' | 'compare';

export interface ScoreEntryState {
  available: boolean;
  focusId: string | null;
  view: EntryView;
  focus: (playerId: string) => void;
  setView: (view: EntryView) => void;
}

export function useScoreEntry(sheet: SheetApi, ownIdentityIds?: string[]): ScoreEntryState {
  const { players } = sheet.state;
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [view, setView] = useState<EntryView>('player');
  const chosen = players.find((player) => player.id === chosenId);
  const own = players.find((player) => ownIdentityIds?.includes(player.id));
  return {
    available: supportsPlayerEntry(sheet.template, sheet.state),
    focusId: (chosen ?? own ?? players[0])?.id ?? null,
    view,
    focus: (playerId) => {
      setChosenId(playerId);
      setView('player');
    },
    setView,
  };
}

export function ScoreTotalsBar({
  sheet,
  entry,
  rows = sheet.summary.rows,
  winners = sheet.summary.winners,
}: {
  sheet: SheetApi;
  entry: ScoreEntryState;
  rows?: SummaryRow[];
  winners?: string[];
}) {
  const { language } = useAppPreferences();
  const { players } = sheet.state;
  if (players.length === 0) return null;
  const showTotals = isRankable(sheet.template);
  return (
    <View style={styles.bar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.barContent}
      >
        {players.map((player) => {
          const selected =
            entry.available && entry.view === 'player' && player.id === entry.focusId;
          const total = rows.find((row) => row.id === player.id)?.total ?? 0;
          return (
            <Pressable
              key={player.id}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: !entry.available }}
              disabled={!entry.available}
              onPress={() => entry.focus(player.id)}
              style={[styles.pill, selected && styles.pillOn]}
            >
              <Text style={[styles.pillName, selected && styles.pillTextOn]} numberOfLines={1}>
                {scorePlayerName(player)}
              </Text>
              {showTotals ? (
                <Text style={[styles.pillTotal, selected && styles.pillTextOn]}>
                  {total.toLocaleString(scoreLocale(language))}
                  {winners.includes(player.id) && total !== 0 ? ' 🏆' : ''}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function CellEditor({ sheet, category }: { sheet: SheetApi; category: ScoreCategory }) {
  const guide = gameGuides[sheet.template.slug];
  return guide && guideMatches(sheet, guide) ? (
    <Card>
      <GuidedCategory sheet={sheet} guide={guide} category={category} />
    </Card>
  ) : (
    <CategoryCard sheet={sheet} cat={category} />
  );
}

function ComparisonTable({ sheet, entry }: { sheet: SheetApi; entry: ScoreEntryState }) {
  const { language } = useAppPreferences();
  const [cell, setCell] = useState<{ playerId: string; categoryKey: string } | null>(null);
  const { template, state, summary } = sheet;
  const categories = gridCategories(template, state);
  const editing = cell && categories.find((category) => category.key === cell.categoryKey);
  const label = (category: ScoreCategory) =>
    templateScoreText(category.labelVi ?? category.label, category.label, language);
  const open = (playerId: string, categoryKey: string) =>
    customInputSlugs.has(template.slug)
      ? entry.focus(playerId)
      : setCell({ playerId, categoryKey });

  return (
    <>
      <Card>
        <Heading>{scoreText('Đối chiếu điểm')}</Heading>
        <Hint>{scoreText('Chạm vào một ô để sửa. Dấu – là chưa nhập.')}</Hint>
        <View style={styles.table}>
          <View style={styles.labels}>
            <View style={styles.headCell} />
            {categories.map((category) => (
              <View key={category.key} style={styles.labelCell}>
                <Text style={styles.label} numberOfLines={2}>
                  {label(category)}
                </Text>
              </View>
            ))}
            {isRankable(template) ? (
              <View style={[styles.labelCell, styles.totalCell]}>
                <Text style={styles.total}>{scoreText('Tổng')}</Text>
              </View>
            ) : null}
          </View>
          <ScrollView horizontal keyboardShouldPersistTaps="handled">
            {state.players.map((player) => (
              <View key={player.id} style={styles.column}>
                <View style={styles.headCell}>
                  <Text style={styles.head} numberOfLines={1}>
                    {scorePlayerName(player)}
                  </Text>
                </View>
                {categories.map((category) => {
                  const text = gridCell(category, player, state, summary);
                  const selected =
                    cell?.playerId === player.id && cell.categoryKey === category.key;
                  return (
                    <Pressable
                      key={category.key}
                      accessibilityRole="button"
                      accessibilityLabel={`${scorePlayerName(player)}, ${label(category)}: ${text}`}
                      accessibilityState={{ selected, disabled: text === '' }}
                      disabled={text === ''}
                      onPress={() => open(player.id, category.key)}
                      style={[styles.cell, selected && styles.cellOn]}
                    >
                      <Text
                        style={[styles.cellText, text === EMPTY_CELL && styles.missing]}
                        numberOfLines={1}
                      >
                        {text}
                      </Text>
                    </Pressable>
                  );
                })}
                {isRankable(template) ? (
                  <View style={[styles.cell, styles.totalCell]}>
                    <Text style={styles.total}>
                      {(
                        summary.rows.find((row) => row.id === player.id)?.total ?? 0
                      ).toLocaleString(scoreLocale(language))}
                    </Text>
                  </View>
                ) : null}
              </View>
            ))}
          </ScrollView>
        </View>
      </Card>
      {cell && editing ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setCell(null)}>
          <Pressable
            accessibilityLabel={scoreText('Xong')}
            style={styles.backdrop}
            onPress={() => setCell(null)}
          />
          <ScrollView style={styles.sheet} keyboardShouldPersistTaps="handled">
            <View style={styles.sheetContent}>
              <CellEditor sheet={{ ...sheet, focusId: cell.playerId }} category={editing} />
              <Button label={scoreText('Xong')} onPress={() => setCell(null)} />
            </View>
          </ScrollView>
        </Modal>
      ) : null}
    </>
  );
}

export function ScoreEntry({
  sheet,
  entry,
  scrollRef,
}: {
  sheet: SheetApi;
  entry: ScoreEntryState;
  scrollRef?: RefObject<ScrollView | null>;
}) {
  useAppPreferences();
  const [top, setTop] = useState(0);
  const Input = scoreInputRegistry[sheet.template.slug] ?? GenericCategories;
  if (!entry.available) return <Input sheet={sheet} />;

  const next = nextPlayer(sheet.state.players, entry.focusId);
  const advance = () => {
    if (next) entry.focus(next.id);
    else entry.setView('compare');
    scrollRef?.current?.scrollTo({ y: top, animated: true });
  };
  return (
    <View style={styles.entry} onLayout={(event) => setTop(event.nativeEvent.layout.y)}>
      <Segmented<EntryView>
        value={entry.view}
        onChange={entry.setView}
        options={[
          { value: 'player', label: scoreText('Từng người') },
          { value: 'compare', label: scoreText('Đối chiếu') },
        ]}
      />
      {entry.view === 'compare' ? (
        <ComparisonTable sheet={sheet} entry={entry} />
      ) : (
        <>
          <Input sheet={{ ...sheet, focusId: entry.focusId }} />
          <Button
            tone="ghost"
            label={
              next
                ? scoreText('Người tiếp theo: {name}', { name: scorePlayerName(next) })
                : scoreText('Đối chiếu cả bàn')
            }
            onPress={advance}
          />
        </>
      )}
    </View>
  );
}

const ROW_HEIGHT = 46;

const styles = themeStyles(() =>
  StyleSheet.create({
    bar: {
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      alignItems: 'center',
    },
    barContent: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
    pill: {
      minWidth: 72,
      maxWidth: 140,
      minHeight: 48,
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
    pillName: { fontSize: 13, fontWeight: '600', color: colors.muted },
    pillTotal: { fontSize: 18, fontWeight: '800', color: colors.text },
    pillTextOn: { color: colors.onPrimary },
    entry: { gap: 12 },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
    sheet: { flexGrow: 0, maxHeight: '70%', backgroundColor: colors.bg },
    sheetContent: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 16, gap: 12 },
    table: { flexDirection: 'row' },
    labels: { width: 124 },
    column: { width: 84 },
    headCell: { height: ROW_HEIGHT, justifyContent: 'center', alignItems: 'center' },
    head: { fontSize: 13, fontWeight: '700', color: colors.muted },
    labelCell: {
      height: ROW_HEIGHT,
      justifyContent: 'center',
      paddingRight: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    label: { fontSize: 13, color: colors.text },
    cell: {
      height: ROW_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    cellOn: { backgroundColor: colors.primarySoft },
    cellText: { fontSize: 16, fontWeight: '600', color: colors.text },
    missing: { color: colors.muted },
    totalCell: { borderTopWidth: 2 },
    total: { fontSize: 17, fontWeight: '800', color: colors.primary },
  }),
);
