import { critterKitchenSetupSchema, type PlayDto, type ScoreTemplate } from '@onboard/shared';
import { useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { Badge, Button, Card, Chip, Heading, Hint } from '../ui/primitives';
import { themeStyles, colors } from '../ui/theme';
import { BgStatsButton } from './bg-stats-button';
import { CritterKitchenInput } from './custom/critter-kitchen-input';
import { FinishDialog } from './finish-dialog';
import { isRoundsGame, needsOutcome, type Player, type Summary } from './model';
import { RuleNotes } from './rule-notes';
import { GameRulesLink } from '../features/games/rules-link';
import { ScoreEntry, ScoreTotalsBar, useScoreEntry } from './score-entry';
import { tiebreakerNotes } from './model';
import { sheetStateFromPlay } from './shared-play-state';
import { useSharedPlaySync } from './use-shared-play-sync';
import { useSheet } from './use-sheet';
import type { RosterApi } from '../api/plays-types';
import { PlayerEditor } from './player-editor';
import { scoreInputRegistry } from './registry';
import { RoundsTable } from './rounds-table';
import {
  scoreFeedbackText,
  scoreLocale,
  scorePlayerName,
  scoreText,
  templateScoreText,
} from './localization';
import { useAppPreferences } from '../ui/preferences';

function usesCritterMealTemplate(play: PlayDto): boolean {
  const definition = play.template?.definition;
  if (play.game.slug !== 'critter-kitchen' || !definition || typeof definition !== 'object')
    return false;
  if (!('categories' in definition) || !Array.isArray(definition.categories)) return false;
  return definition.categories.some(
    (category) =>
      !!category && typeof category === 'object' && 'key' in category && category.key === 'meal',
  );
}

export function SharedScoreSheet({
  template,
  play,
  currentUserId,
  onExit,
  onPlayChange,
  onStartNewPlay,
  roster,
  guestActions,
}: {
  template: ScoreTemplate;
  play: PlayDto;
  currentUserId: string;
  onExit: () => void;
  onPlayChange: (play: PlayDto) => void;
  onStartNewPlay?: () => void;
  roster?: RosterApi;
  guestActions?: ReactNode;
}) {
  useAppPreferences();
  const players: Player[] = play.players.map((row) => ({
    id: row.identity.id,
    name: row.identity.displayName,
    kind: row.identity.kind,
  }));
  const [editingFinal, setEditingFinal] = useState(false);
  const [savingFinal, setSavingFinal] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const sheet = useSheet(template, players, {
    actorId: currentUserId,
    saved: sheetStateFromPlay(template, play),
    editableIdentityIds: play.editableIdentityIds,
    canManage: play.canManage,
    canEdit: play.status === 'draft' || editingFinal,
  });
  const sync = useSharedPlaySync(play.id, currentUserId, play, sheet, onPlayChange, editingFinal);
  const entry = useScoreEntry(sheet, play.canManage ? undefined : play.editableIdentityIds);
  const [finishing, setFinishing] = useState(false);
  const [setupPending, setSetupPending] = useState(
    () => usesCritterMealTemplate(play) && !critterKitchenSetupSchema.safeParse(play.setup).success,
  );
  const setupPendingRef = useRef(setupPending);
  const changeSetupPending = (pending: boolean) => {
    setupPendingRef.current = pending;
    setSetupPending(pending);
  };
  const { state } = sheet;
  const current = sync.serverPlay;
  const guidedCritter = usesCritterMealTemplate(current);
  const setupMissing = guidedCritter && !critterKitchenSetupSchema.safeParse(current.setup).success;
  const setupMustWait = setupPending || setupMissing;
  const roundsGame = isRoundsGame(template);
  const showRounds = roundsGame && !scoreInputRegistry[template.slug];
  const finishSummary: Summary = guidedCritter
    ? {
        rows: current.players.map((row) => ({
          id: row.identity.id,
          name: row.identity.displayName,
          total: row.computed?.total ?? 0,
          rank: row.computed?.rank ?? null,
        })),
        winners: current.players
          .filter((row) => row.computed?.isWinner)
          .map((row) => row.identity.id),
        note: current.tieUnresolved
          ? 'Đang hòa điểm. Xem cách phân thắng trong ghi chú luật.'
          : null,
        error: setupMustWait
          ? 'Lưu xong thiết lập chung trước khi chốt ván.'
          : current.status === 'draft' && current.players.some((row) => row.computed === null)
            ? 'Hoàn tất các trường món cuối còn thiếu trước khi chốt.'
            : null,
        result: null,
      }
    : sheet.summary;

  const saveFinalEdits = async () => {
    setSavingFinal(true);
    try {
      await sync.saveFinalEdits();
      setEditingFinal(false);
    } catch (err) {
      sync.reportError(err);
    } finally {
      setSavingFinal(false);
    }
  };
  const cancelFinalEdits = () => {
    sync.discardPending();
    setEditingFinal(false);
  };

  const finalize = async () => {
    if (
      setupPendingRef.current ||
      (usesCritterMealTemplate(sync.serverPlay) &&
        !critterKitchenSetupSchema.safeParse(sync.serverPlay.setup).success)
    ) {
      throw new Error('Lưu xong thiết lập chung trước khi chốt ván.');
    }
    if (finishSummary.error) throw new Error(finishSummary.error);
    await sync.flush();
    const finalPlay = await api<PlayDto>(`/plays/${play.id}/finalize`, { method: 'POST' });
    onPlayChange(finalPlay);
    return {
      memberCount: finalPlay.players.filter((p) => p.identity.kind !== 'guest').length,
      guestCount: finalPlay.players.filter((p) => p.identity.kind === 'guest').length,
    };
  };

  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <ScoreTotalsBar
        sheet={sheet}
        entry={entry}
        {...(guidedCritter ? { rows: finishSummary.rows, winners: finishSummary.winners } : {})}
      />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.column}>
          <View style={styles.header}>
            <Hint>
              {scoreText('Bảng điểm chung')} · {scoreText('Nhập chi tiết')} · {current.game.name} ·{' '}
              {current.status === 'final' ? scoreText('Đã chốt') : scoreText('Đang chơi')}
            </Hint>
            <Button label={scoreText('Về kèo')} tone="ghost" onPress={onExit} />
          </View>

          <GameRulesLink slug={current.game.slug} />

          {roster && current.canManage && current.status === 'draft' ? (
            <PlayerEditor sheet={sheet} roster={roster} />
          ) : null}
          <Card>
            <Heading>{scoreText('Người chơi')}</Heading>
            {current.players
              .slice()
              .sort((a, b) => a.seat - b.seat)
              .map((row) => (
                <View key={row.identity.id} style={styles.playerRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.playerName}>
                      {scorePlayerName({
                        name: row.identity.displayName,
                        ...(!row.identity.displayName ? { fallbackSeat: row.seat } : {}),
                      })}
                    </Text>
                    {row.identity.kind !== 'member' ? (
                      <Hint>
                        {row.identity.kind === 'guest'
                          ? scoreText('Khách')
                          : scoreText('Ngoài CLB')}
                      </Hint>
                    ) : null}
                  </View>
                  {current.editableIdentityIds.includes(row.identity.id) || current.canManage ? (
                    <Badge label={scoreText('Bạn có thể nhập')} />
                  ) : null}
                </View>
              ))}
            <Hint>
              {current.canManage
                ? scoreText('Bạn là chủ bàn và có thể nhập điểm cho mọi người.')
                : scoreText('Bạn chỉ sửa được hàng điểm gắn với tài khoản của mình.')}
            </Hint>
          </Card>

          {needsOutcome(template) &&
          !(
            template.slug === 'vantage' &&
            template.templateVersion >= 3 &&
            template.categories.some((c) => c.key === 'sessionEnded')
          ) ? (
            <Card>
              <Heading>{scoreText('Kết quả ván')}</Heading>
              {sheet.canManage ? (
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
              ) : (
                <Hint>
                  {state.outcome === 'win'
                    ? scoreText('Chủ bàn đã chọn cả đội thắng.')
                    : state.outcome === 'loss'
                      ? scoreText('Chủ bàn đã chọn cả đội thua.')
                      : scoreText('Chờ chủ bàn nhập kết quả.')}
                </Hint>
              )}
            </Card>
          ) : null}

          {guidedCritter ? (
            <CritterKitchenInput
              sheet={sheet}
              setup={current.setup}
              play={current}
              onSetupSaved={onPlayChange}
              onSetupPendingChange={changeSetupPending}
            />
          ) : showRounds ? (
            <RoundsTable sheet={sheet} />
          ) : (
            <ScoreEntry sheet={sheet} entry={entry} scrollRef={scrollRef} />
          )}

          <ServerResults play={current} template={template} />

          {guestActions}
          <RuleNotes notes={tiebreakerNotes(template)} />

          <Card>
            <Text style={styles.sync}>
              {sync.error
                ? scoreText('Một số điểm chưa được lưu.')
                : editingFinal
                  ? scoreText('Đang sửa ván đã chốt. Bấm lưu để cập nhật kết quả.')
                  : sync.unsynced > 0
                    ? scoreText('Đang lưu điểm…')
                    : sync.connected
                      ? scoreText('Điểm đã được lưu.')
                      : scoreText('Đang kết nối với bàn...')}
            </Text>
            {sync.error ? (
              <Text style={styles.error}>
                {scoreFeedbackText(sync.error, scoreText('Chưa lưu được điểm.'))}
              </Text>
            ) : null}
            {!editingFinal && sync.blocked && sync.unsynced > 0 ? (
              <View style={styles.wrap}>
                <Button label={scoreText('Thử lưu lại')} tone="ghost" onPress={sync.retrySync} />
                <Button
                  label={scoreText('Bỏ điểm chưa lưu')}
                  tone="ghost"
                  onPress={sync.discardPending}
                />
              </View>
            ) : null}
            {current.warnings.map((warning) => {
              const message = scoreFeedbackText(warning, '');
              return message ? <Hint key={warning}>{message}</Hint> : null;
            })}
            {current.status === 'draft' && current.canManage ? (
              <Button
                label={scoreText('Chốt ván')}
                onPress={() => setFinishing(true)}
                disabled={setupMustWait || sync.unsynced > 0 || !sync.connected || !!sync.error}
              />
            ) : null}
            {current.status === 'final' ? (
              <>
                <Badge label={scoreText('Đã chốt kết quả')} />
                {current.editedAfterFinal ? (
                  <Hint>{scoreText('Điểm đã được sửa sau khi chốt.')}</Hint>
                ) : null}
                {editingFinal ? (
                  <View style={styles.wrap}>
                    <Button
                      label={savingFinal ? scoreText('Đang lưu...') : scoreText('Lưu điểm đã sửa')}
                      disabled={savingFinal}
                      onPress={() => void saveFinalEdits()}
                    />
                    <Button
                      label={scoreText('Hủy sửa')}
                      tone="ghost"
                      disabled={savingFinal}
                      onPress={cancelFinalEdits}
                    />
                  </View>
                ) : current.canManage ? (
                  <Button
                    label={scoreText('Sửa điểm')}
                    tone="ghost"
                    onPress={() => setEditingFinal(true)}
                  />
                ) : null}
                {!editingFinal ? <BgStatsButton play={current} template={template} /> : null}
                {!editingFinal && current.canManage && onStartNewPlay ? (
                  <Button label={scoreText('Bắt đầu ván mới')} onPress={onStartNewPlay} />
                ) : null}
              </>
            ) : null}
          </Card>
        </View>
      </ScrollView>
      {current.status === 'draft' && current.canManage ? (
        <FinishDialog
          sheet={sheet}
          summary={finishSummary}
          visible={finishing}
          onClose={() => setFinishing(false)}
          onConfirm={finalize}
          onDone={() => setFinishing(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

function ServerResults({ play, template }: { play: PlayDto; template: ScoreTemplate }) {
  const { language } = useAppPreferences();
  const rows = play.players
    .slice()
    .sort((a, b) => (a.computed?.rank ?? 99) - (b.computed?.rank ?? 99) || a.seat - b.seat);
  return (
    <Card>
      <Heading>{scoreText('Kết quả')}</Heading>
      {rows.every((row) => row.computed === null) ? (
        <Hint>{scoreText('Nhập điểm để xem tổng điểm và thứ hạng.')}</Hint>
      ) : null}
      {rows.map((row) => (
        <View key={row.identity.id} style={styles.resultRow}>
          <Text style={styles.rank}>{row.computed?.rank ? `#${row.computed.rank}` : '—'}</Text>
          <Text style={styles.playerName} numberOfLines={1}>
            {scorePlayerName({
              name: row.identity.displayName,
              ...(!row.identity.displayName ? { fallbackSeat: row.seat } : {}),
            })}
            {row.computed?.isWinner ? ' 🏆' : ''}
          </Text>
          <Text style={styles.total}>
            {row.computed?.total.toLocaleString(scoreLocale(language)) ?? '—'}
          </Text>
          <View style={styles.breakdown}>
            {template.categories.flatMap((category) => {
              const points = row.computed?.categories[category.key];
              return points === undefined || points === 0
                ? []
                : [
                    <Text key={`${row.identity.id}-${category.key}`} style={styles.meta}>
                      {templateScoreText(
                        category.labelVi ?? category.label,
                        category.label,
                        language,
                      )}
                      : {points}
                    </Text>,
                  ];
            })}
          </View>
        </View>
      ))}
      {play.tieUnresolved ? (
        <Hint>{scoreText('Đang hòa điểm. Xem cách phân thắng trong ghi chú luật.')}</Hint>
      ) : null}
    </Card>
  );
}

const styles = themeStyles(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, alignItems: 'center' },
    column: { width: '100%', maxWidth: 720, gap: 12 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    playerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    resultRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    playerName: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
    rank: { width: 30, color: colors.muted, fontWeight: '700' },
    total: { fontSize: 20, fontWeight: '800', color: colors.primary },
    breakdown: { width: '100%', gap: 2, paddingLeft: 38 },
    meta: { color: colors.muted, fontSize: 12 },
    wrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    sync: { color: colors.text, fontSize: 13, fontWeight: '600' },
    error: { color: colors.danger, fontSize: 13 },
  }),
);
