import type { ScoreTemplate } from '@onboard/shared';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { playsApi as defaultPlaysApi, type PlaysApi } from '../api/plays';
import { CURRENT_IDENTITY_ID } from '../mock/club';
import { NumberField } from '../ui/number-field';
import { Button, Card, Chip, Heading, Hint, Segmented } from '../ui/primitives';
import { themeStyles, colors } from '../ui/theme';
import { Flash, PresenceLabel } from './cell-flash';
import { clearDraft, saveDraft, saveResult } from './draft-storage';
import { FinishDialog } from './finish-dialog';
import { OrleansCalculator } from './custom/orleans-calculator';
import {
  expansionsOf,
  isCoop,
  isRankable,
  isRoundsGame,
  needsOutcome,
  tiebreakerNotes,
  type Player,
  type SheetMode,
  type SheetState,
} from './model';
import { LocalPlayerEditor } from './local-player-editor';
import { PlayerEditor } from './player-editor';
import { scoreInputRegistry } from './registry';
import { RoundsTable } from './rounds-table';
import { RuleNotes } from './rule-notes';
import { GameRulesLink } from '../features/games/rules-link';
import { ScoreEntry, ScoreTotalsBar, useScoreEntry } from './score-entry';
import { SummaryCard } from './summary-card';
import { usePlaySync } from './use-play-sync';
import { useSheet } from './use-sheet';
import { QUICK_KEY } from '../api/plays-types';
import { scoreFeedbackText, scorePlayerName, scoreText, templateDataText } from './localization';
import { useAppPreferences } from '../ui/preferences';

export interface ScoreSheetProps {
  template: ScoreTemplate;
  localPlayers?: boolean;
  detailedOnly?: boolean;
  players: Player[];
  playId?: string;
  saved?: SheetState | null;
  onExit?: () => void;
  api?: PlaysApi;
  actorId?: string;
  restoredFromDraft?: boolean;
  editingFinal?: boolean;
  onStateChange?: (state: SheetState) => void;
}

export function ScoreSheet({
  template,
  players,
  localPlayers = false,
  detailedOnly = false,
  playId,
  saved,
  onExit,
  api: playsApi = defaultPlaysApi,
  actorId = CURRENT_IDENTITY_ID,
  restoredFromDraft = !!saved,
  editingFinal = false,
  onStateChange,
}: ScoreSheetProps) {
  useAppPreferences();
  const sheet = useSheet(template, players, {
    actorId,
    saved,
    allowIncompleteRoster: localPlayers,
  });
  const [customInputGeneration, setCustomInputGeneration] = useState(0);
  const sync = usePlaySync(playId, sheet, playsApi, editingFinal);
  const entry = useScoreEntry(sheet);
  const scrollRef = useRef<ScrollView>(null);
  const { state } = sheet;
  useEffect(() => {
    onStateChange?.(state);
  }, [onStateChange, state]);
  const expansions = expansionsOf(template);
  const detailed = detailedOnly || state.mode === 'detailed';
  const [finishing, setFinishing] = useState(false);
  const [notice, setNotice] = useState<string | null>(
    restoredFromDraft ? 'Đã khôi phục bản nháp.' : null,
  );

  const saveNow = async () => {
    if (!playId) return;
    try {
      await saveDraft(playId, state);
      setNotice('Đã lưu nháp.');
    } catch {
      setNotice('Không lưu được bản nháp.');
    }
  };

  const resetScoreSheet = () => {
    if (!sheet.canManage) return;
    sheet.reset();
    setCustomInputGeneration((generation) => generation + 1);
  };

  const confirmFinish = async () => {
    if (!playId) throw new Error('missing play');
    await sync.flush();
    const receipt = await playsApi.finish(playId, {
      outcome: needsOutcome(template) ? state.outcome : undefined,
      players: state.players.map((p) => ({ identityId: p.id, kind: p.kind ?? 'member' })),
      winners: sheet.summary.winners,
      rows: sheet.summary.rows,
    });
    await saveResult(playId, {
      finishedAt: new Date().toISOString(),
      rows: sheet.summary.rows,
      winners: sheet.summary.winners,
      ...receipt,
    });
    await clearDraft(playId);
    return receipt;
  };

  if (localPlayers && !playId && template.slug === 'orleans' && template.templateVersion === 2) {
    return <OrleansCalculator sheet={sheet} />;
  }

  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <ScoreTotalsBar sheet={sheet} entry={entry} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.column}>
          <Hint>
            {template.mode === 'coop'
              ? scoreText('Co-op')
              : template.winRule === 'lowest'
                ? scoreText('Điểm thấp nhất thắng')
                : template.winRule === 'objective'
                  ? scoreText('Thắng theo mục tiêu')
                  : scoreText('Điểm cao nhất thắng')}
            {' · '}
            {template.playerCount?.min}-{template.playerCount?.max} {scoreText('người')}
          </Hint>

          <GameRulesLink slug={template.slug} />

          {!detailedOnly && !editingFinal ? (
            <Segmented<SheetMode>
              value={state.mode}
              onChange={sheet.setMode}
              options={[
                { value: 'quick', label: scoreText('Nhanh (chỉ tổng)') },
                { value: 'detailed', label: scoreText('Chi tiết') },
              ]}
            />
          ) : null}

          {localPlayers ? (
            <LocalPlayerEditor sheet={sheet} />
          ) : playsApi.roster && !editingFinal ? (
            <PlayerEditor sheet={sheet} roster={playsApi.roster} />
          ) : null}

          {needsOutcome(template) &&
          !(
            template.slug === 'vantage' &&
            template.templateVersion >= 3 &&
            template.categories.some((c) => c.key === 'sessionEnded')
          ) ? (
            <Card>
              <Heading>{scoreText('Kết quả ván')}</Heading>
              <View style={styles.wrap}>
                <Chip
                  label={scoreText('Thắng')}
                  tint={colors.success}
                  selected={state.outcome === 'win'}
                  onPress={() => sheet.setOutcome('win')}
                />
                <Chip
                  label={scoreText('Thua')}
                  tint={colors.danger}
                  selected={state.outcome === 'loss'}
                  onPress={() => sheet.setOutcome('loss')}
                />
              </View>
            </Card>
          ) : null}

          {!detailed && isRankable(template) ? (
            <Card>
              <Heading>{scoreText('Tổng điểm mỗi người')}</Heading>
              {state.players.map((p) => (
                <View key={p.id} style={styles.quickRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.quickName}>{scorePlayerName(p)}</Text>
                    <PresenceLabel
                      sheet={sheet}
                      id={p.id}
                      name={p.name}
                      fallbackSeat={p.fallbackSeat}
                    />
                  </View>
                  <Flash sheet={sheet} id={p.id} cat={QUICK_KEY}>
                    <NumberField
                      value={state.quickTotals[p.id] ?? 0}
                      width={96}
                      onChange={(n) => sheet.setQuickTotal(p.id, n)}
                    />
                  </Flash>
                </View>
              ))}
            </Card>
          ) : null}

          {detailed ? (
            <>
              {expansions.length > 0 ? (
                <Card>
                  <Heading>{scoreText('Bản mở rộng')}</Heading>
                  {expansions.map((e) => (
                    <View key={e} style={styles.quickRow}>
                      <Text style={styles.quickName}>{templateDataText(e)}</Text>
                      <Switch
                        value={state.expansions.includes(e)}
                        onValueChange={() => sheet.toggleExpansion(e)}
                      />
                    </View>
                  ))}
                </Card>
              ) : null}

              {isRoundsGame(template) && !scoreInputRegistry[template.slug] ? (
                <RoundsTable sheet={sheet} />
              ) : (
                <ScoreEntry
                  key={customInputGeneration}
                  sheet={sheet}
                  entry={entry}
                  scrollRef={scrollRef}
                />
              )}
            </>
          ) : isCoop(template) ? (
            <Hint>
              {scoreText('Chuyển sang chế độ Chi tiết để ghi số phi vụ thành công/thất bại.')}
            </Hint>
          ) : null}

          <SummaryCard sheet={sheet} />

          <RuleNotes notes={tiebreakerNotes(template)} />

          {playId ? (
            <Card>
              <Text style={styles.sync}>
                {editingFinal
                  ? scoreText('Đang sửa ván đã chốt. Bấm lưu để cập nhật kết quả.')
                  : sync.unsynced > 0
                    ? scoreText('Đang lưu điểm…')
                    : scoreText('Điểm đã được lưu.')}
              </Text>
              {notice ? <Hint>{scoreFeedbackText(notice)}</Hint> : null}
              <View style={styles.wrap}>
                {editingFinal ? (
                  <Button label={scoreText('Hủy sửa')} tone="ghost" onPress={() => onExit?.()} />
                ) : (
                  <Button label={scoreText('Lưu nháp')} tone="ghost" onPress={saveNow} />
                )}
                <Button
                  label={editingFinal ? scoreText('Lưu điểm đã sửa') : scoreText('Kết thúc ván')}
                  onPress={() => setFinishing(true)}
                />
              </View>
            </Card>
          ) : null}

          {!editingFinal ? (
            <Button label={scoreText('Làm lại từ đầu')} tone="ghost" onPress={resetScoreSheet} />
          ) : null}
        </View>
      </ScrollView>
      {playId ? (
        <FinishDialog
          sheet={sheet}
          visible={finishing}
          onClose={() => setFinishing(false)}
          onConfirm={confirmFinish}
          onDone={() => {
            setFinishing(false);
            onExit?.();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = themeStyles(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, alignItems: 'center' },
    column: { width: '100%', maxWidth: 720, gap: 12 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    quickRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    quickName: { fontSize: 15, fontWeight: '600', color: colors.text },
    sync: { fontSize: 13, color: colors.muted },
  }),
);
