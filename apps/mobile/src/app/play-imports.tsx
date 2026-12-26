import {
  parseBgStatsExport,
  type PlayImportSource,
  type PlayImportStatusDto,
} from '@onboard/shared';
import { Link, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text } from 'react-native';
import { RequireLogin } from '../auth/require-login';
import { Page } from '../features/auth/auth-ui';
import { errorMessage } from '../features/errors';
import {
  deleteImports,
  getImportStatus,
  importBgStats,
  startBggSync,
  waitForBggSync,
} from '../features/play-imports/api';
import { pickJsonFile } from '../features/play-imports/pick-json';
import { formatNumber } from '../features/stats/stats-text';
import { useFetch } from '../features/use-fetch';
import { getActiveLanguage, t, translateKnown } from '../ui/i18n';
import { useAppPreferences } from '../ui/preferences';
import { Button, Card, Heading, Hint } from '../ui/primitives';
import { colors, themeStyles } from '../ui/theme';

interface Outcome {
  text: string;
  failed: boolean;
}

function useAction(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Outcome | null>(null);
  const run = async (action: () => Promise<Outcome | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
      reload();
    } catch (error) {
      setMessage({ text: translateKnown(errorMessage(error)), failed: true });
    } finally {
      setBusy(false);
    }
  };
  return { busy, message, run };
}

function Message({ message }: { message: Outcome | null }) {
  if (!message) return null;
  return (
    <Text accessibilityRole="alert" style={message.failed ? styles.error : styles.success}>
      {message.text}
    </Text>
  );
}

function DeleteButton({
  source,
  action,
}: {
  source: PlayImportSource;
  action: ReturnType<typeof useAction>;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming)
    return (
      <Button
        tone="ghost"
        label={t('Xóa ván đã nhập')}
        disabled={action.busy}
        onPress={() => setConfirming(true)}
      />
    );
  return (
    <>
      <Hint>{t('Chỉ xóa bản đã nhập vào OnBoardVN. Dữ liệu gốc không đổi.')}</Hint>
      <Button
        label={t('Xác nhận xóa')}
        disabled={action.busy}
        onPress={() =>
          void action.run(async () => {
            await deleteImports(source);
            setConfirming(false);
            return { text: t('Đã xóa.'), failed: false };
          })
        }
      />
      <Button tone="ghost" label={t('Hủy')} onPress={() => setConfirming(false)} />
    </>
  );
}

function BgStatsCard({ plays, reload }: { plays: number; reload: () => void }) {
  const action = useAction(reload);
  const importFile = () =>
    action.run(async () => {
      const raw = await pickJsonFile().catch(() => undefined);
      if (raw === null) return null;
      const result = parseBgStatsExport(raw);
      if (!result) return { text: t('Đây không phải file xuất từ BG Stats.'), failed: true };
      if (result.plays.length > 0) await importBgStats(result.plays);
      return {
        text: t('Đã nhập {count} ván, bỏ qua {skipped} ván.', {
          count: formatNumber(result.plays.length),
          skipped: formatNumber(result.skipped),
        }),
        failed: false,
      };
    });

  return (
    <Card>
      <Heading>BG Stats</Heading>
      <Hint>
        {t('Trong BG Stats, mở phần cài đặt và xuất dữ liệu ra file JSON, rồi chọn file đó ở đây.')}
      </Hint>
      <Hint>{t('Nhập lại file mới sẽ cập nhật ván cũ, không tạo ván trùng.')}</Hint>
      <Text style={styles.count}>{t('Đã nhập {count} ván', { count: formatNumber(plays) })}</Text>
      {Platform.OS === 'web' ? (
        <Button
          label={action.busy ? t('Đang nhập…') : t('Chọn file BG Stats')}
          disabled={action.busy}
          onPress={() => void importFile()}
        />
      ) : (
        <Hint>{t('Mở OnBoardVN trên trình duyệt để chọn file.')}</Hint>
      )}
      {plays > 0 ? <DeleteButton source="bgstats" action={action} /> : null}
      <Message message={action.message} />
    </Card>
  );
}

function BggCard({ bgg, reload }: { bgg: PlayImportStatusDto['bgg']; reload: () => void }) {
  const action = useAction(reload);
  const running = bgg.status === 'running';

  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    waitForBggSync(controller.signal).then(reload, () => {});
    return () => controller.abort();
  }, [running, reload]);

  return (
    <Card>
      <Heading>BoardGameGeek</Heading>
      {!bgg.available ? (
        <Hint>{t('Đồng bộ BGG chưa được bật trên máy chủ này.')}</Hint>
      ) : !bgg.username ? (
        <>
          <Hint>{t('Thêm username BGG trong trang Tài khoản trước.')}</Hint>
          <Link href="/account" style={styles.link}>
            {t('Mở trang Tài khoản')}
          </Link>
        </>
      ) : (
        <>
          <Hint>
            {t(
              'Lấy ván công khai của {username}. Sau lần đầu, ván mới tự cập nhật mỗi ngày khi mở trang thống kê.',
              {
                username: bgg.username,
              },
            )}
          </Hint>
          <Text style={styles.count}>
            {t('Đã nhập {count} ván', { count: formatNumber(bgg.plays) })}
          </Text>
          {bgg.lastSyncedAt ? (
            <Hint>
              {t('Lần đồng bộ gần nhất: {time}', {
                time: new Date(bgg.lastSyncedAt).toLocaleString(
                  getActiveLanguage() === 'en' ? 'en-US' : 'vi-VN',
                ),
              })}
            </Hint>
          ) : null}
          <Button
            label={running ? t('Đang đồng bộ…') : t('Đồng bộ từ BGG')}
            disabled={running || action.busy}
            onPress={() =>
              void action.run(async () => {
                await startBggSync();
                return null;
              })
            }
          />
          {bgg.status === 'failed' && bgg.error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {translateKnown(bgg.error)}
            </Text>
          ) : null}
        </>
      )}
      {bgg.plays > 0 && !running ? <DeleteButton source="bgg" action={action} /> : null}
      <Message message={action.message} />
      <Link href="https://boardgamegeek.com" style={styles.link}>
        {t('Dữ liệu từ BoardGameGeek')}
      </Link>
    </Card>
  );
}

function ImportsContent() {
  const load = useCallback((signal: AbortSignal) => getImportStatus(signal), []);
  const { data, error, reload } = useFetch(load);
  if (error && !data)
    return (
      <Card>
        <Hint>{translateKnown(error)}</Hint>
        <Button tone="ghost" label={t('Thử lại')} onPress={reload} />
      </Card>
    );
  if (!data) return <ActivityIndicator />;
  return (
    <>
      <BgStatsCard plays={data.bgstats.plays} reload={reload} />
      <BggCard bgg={data.bgg} reload={reload} />
      <Hint>
        {t('Ván cùng game, cùng ngày có ở nhiều nơi chỉ được tính một lần trong thống kê.')}
      </Hint>
    </>
  );
}

export default function PlayImportsScreen() {
  useAppPreferences();
  return (
    <Page>
      <Stack.Screen options={{ title: t('Đồng bộ ván chơi') }} />
      <RequireLogin reason={t('Đăng nhập để đồng bộ ván chơi.')}>
        <ImportsContent />
      </RequireLogin>
    </Page>
  );
}

const styles = themeStyles(() =>
  StyleSheet.create({
    count: { fontSize: 15, fontWeight: '600', color: colors.text },
    link: { color: colors.primary, textDecorationLine: 'underline', fontSize: 14 },
    error: { color: colors.danger, fontSize: 14 },
    success: { color: colors.success, fontSize: 14 },
  }),
);
