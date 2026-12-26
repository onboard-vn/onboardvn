import type { PlayStatsDto } from '@onboard/shared';
import { Link, Stack } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import { RequireLogin } from '../auth/require-login';
import { Page } from '../features/auth/auth-ui';
import { getImportStatus, startBggSync, waitForBggSync } from '../features/play-imports/api';
import { isBggSyncDue } from '../features/play-imports/sync-due';
import { shareStats } from '../features/stats/share-stats';
import { formatHours, formatNumber, headlineStats, statsTitle } from '../features/stats/stats-text';
import { useFetch } from '../features/use-fetch';
import { getActiveLanguage, t, translateKnown } from '../ui/i18n';
import { useAppPreferences } from '../ui/preferences';
import { Button, Card, Chip, Heading, Hint } from '../ui/primitives';
import { colors, space, themeStyles } from '../ui/theme';

interface BarRow {
  key: string;
  label: ReactNode;
  value: number;
  text: string;
}

function BarList({ title, rows }: { title: string; rows: BarRow[] }) {
  if (rows.length === 0) return null;
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <Card>
      <Heading>{title}</Heading>
      {rows.map((row) => (
        <View key={row.key} style={styles.barRow}>
          <View style={styles.barHead}>
            <Text style={styles.barLabel} numberOfLines={1}>
              {row.label}
            </Text>
            <Text style={styles.barValue}>{row.text}</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${(row.value / max) * 100}%` }]} />
          </View>
        </View>
      ))}
    </Card>
  );
}

function MonthChart({ months }: { months: number[] }) {
  const max = Math.max(1, ...months);
  return (
    <Card>
      <Heading>{t('Số ván theo tháng')}</Heading>
      <View style={styles.months}>
        {months.map((plays, index) => (
          <View
            key={index}
            style={styles.month}
            accessible
            accessibilityLabel={t('Tháng {month}: {count} ván', {
              month: index + 1,
              count: plays,
            })}
          >
            <Text style={styles.barValue}>{plays || ''}</Text>
            <View style={[styles.column, { height: (plays / max) * 96 }]} />
            <Text style={styles.cellLabel}>{index + 1}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function StatsBody({ stats }: { stats: PlayStatsDto }) {
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plays = (count: number) => t('{count} ván', { count: formatNumber(count) });

  const share = async () => {
    setSharing(true);
    setError(null);
    try {
      await shareStats(stats);
    } catch {
      setError(t('Không tạo được ảnh. Thử lại.'));
    } finally {
      setSharing(false);
    }
  };

  if (stats.plays === 0)
    return (
      <Card>
        <Hint>{t('Chưa có ván nào đã chốt trong thời gian này.')}</Hint>
      </Card>
    );

  return (
    <>
      <Card>
        <Heading>{statsTitle(stats.year)}</Heading>
        <View style={styles.grid}>
          {headlineStats(stats).map(({ label, value }) => (
            <View key={label} style={styles.cell}>
              <Text style={styles.cellValue}>{value}</Text>
              <Text style={styles.cellLabel}>{label}</Text>
            </View>
          ))}
        </View>
        {stats.estimatedPlays > 0 ? (
          <Hint>
            {t('{count} ván không có giờ chơi rõ ràng nên tính theo thời lượng của game.', {
              count: formatNumber(stats.estimatedPlays),
            })}
          </Hint>
        ) : null}
        <Button
          label={sharing ? t('Đang tạo ảnh…') : t('Chia sẻ')}
          disabled={sharing}
          onPress={() => void share()}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </Card>

      <BarList
        title={t('Chơi nhiều nhất')}
        rows={stats.topGames.map((game) => ({
          key: game.slug ?? game.name,
          label: game.slug ? (
            <Link href={{ pathname: '/games/[slug]', params: { slug: game.slug } }}>
              {game.name}
            </Link>
          ) : (
            game.name
          ),
          value: game.minutes,
          text: `${formatHours(game.minutes)} · ${plays(game.plays)}`,
        }))}
      />
      <MonthChart months={stats.months} />
      <BarList
        title={t('Chơi cùng nhiều nhất')}
        rows={stats.topPlayers.map((player, index) => ({
          key: `${index}`,
          label: player.name,
          value: player.plays,
          text: plays(player.plays),
        }))}
      />
      <BarList
        title={t('Loại game')}
        rows={stats.categories.map((category) => ({
          key: category.name,
          label: getActiveLanguage() === 'en' ? category.name : (category.nameVi ?? category.name),
          value: category.plays,
          text: plays(category.plays),
        }))}
      />
      <BarList
        title={t('Năm phát hành')}
        rows={stats.releaseYears.map((entry) => ({
          key: String(entry.year),
          label: String(entry.year),
          value: entry.plays,
          text: plays(entry.plays),
        }))}
      />
    </>
  );
}

function useBggAutoSync(onUpdated: () => void) {
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      if (!isBggSyncDue(await getImportStatus(controller.signal))) return;
      await startBggSync();
      await waitForBggSync(controller.signal);
      if (!controller.signal.aborted) onUpdated();
    };
    refresh().catch(() => {});
    return () => controller.abort();
  }, [onUpdated]);
}

function StatsContent() {
  const [year, setYear] = useState<number | null>(() => new Date().getFullYear());
  const load = useCallback(
    (signal: AbortSignal) =>
      api<PlayStatsDto>('/me/play-stats', { signal, query: { year: year ?? undefined } }),
    [year],
  );
  const { data, error, loading, reload } = useFetch(load);
  useBggAutoSync(reload);

  if (error)
    return (
      <Card>
        <Hint>{translateKnown(error)}</Hint>
        <Button tone="ghost" label={t('Thử lại')} onPress={reload} />
      </Card>
    );
  if (!data) return loading ? <ActivityIndicator /> : null;

  const years = [...new Set([new Date().getFullYear(), ...data.years])].sort((a, b) => b - a);
  return (
    <>
      <View style={styles.years}>
        {years.map((option) => (
          <Chip
            key={option}
            label={String(option)}
            selected={year === option}
            onPress={() => setYear(option)}
          />
        ))}
        <Chip label={t('Tất cả')} selected={year === null} onPress={() => setYear(null)} />
      </View>
      <StatsBody key={String(data.year)} stats={data} />
      <Link href="/play-imports" style={styles.link}>
        {t('Đồng bộ với BG Stats và BoardGameGeek')}
      </Link>
    </>
  );
}

export default function StatsScreen() {
  useAppPreferences();
  return (
    <Page>
      <Stack.Screen options={{ title: t('Thống kê chơi') }} />
      <RequireLogin reason={t('Đăng nhập để xem thống kê chơi.')}>
        <StatsContent />
      </RequireLogin>
    </Page>
  );
}

const styles = themeStyles(() =>
  StyleSheet.create({
    years: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
    cell: { width: '33.33%', paddingRight: space.sm, gap: 2 },
    cellValue: { fontSize: 22, fontWeight: '800', color: colors.text },
    cellLabel: { fontSize: 12, color: colors.muted },
    barRow: { gap: 4 },
    barHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
    barLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
    barValue: { fontSize: 12, color: colors.muted },
    track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceMuted },
    fill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
    months: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, minHeight: 132 },
    month: { flex: 1, alignItems: 'center', gap: 2 },
    column: { width: '100%', borderRadius: 3, backgroundColor: colors.primary },
    error: { color: colors.danger },
    link: { color: colors.primary, textDecorationLine: 'underline', fontSize: 14 },
  }),
);
