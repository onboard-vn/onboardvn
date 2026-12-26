import {
  MIDPOINT_MIN_ORIGINS,
  type Area,
  type MidpointCandidateDto,
  type MidpointDto,
  type OriginSource,
} from '@onboard/shared';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { api } from '../../api/client';
import { getActiveLanguage, t } from '../../ui/i18n';
import { useAppPreferences } from '../../ui/preferences';
import { space } from '../../ui/theme';
import {
  Body,
  Box,
  Btn,
  FormError,
  Muted,
  Row,
  SectionTitle,
  TextField,
  TextLink,
  confirmAsync,
  useAction,
} from '../events/ui';
import { useFetch } from '../use-fetch';
import { AreaPicker } from './area-picker';

const SOURCE_TEXT: Record<OriginSource, string> = {
  self: 'Đang dùng vị trí bạn ghim cho kèo này.',
  profile: 'Đang dùng khu vực trong hồ sơ của bạn.',
  host: 'Đang dùng vị trí người tạo kèo nhập giúp.',
};

type Editing =
  { kind: 'self' } | { kind: 'member'; userId: string; name: string } | { kind: 'guest' };

const km = (value: number) =>
  value.toLocaleString(getActiveLanguage() === 'en' ? 'en-US' : 'vi-VN', {
    maximumFractionDigits: 1,
  });

export function MidpointSection({
  meetupId,
  provinceCode,
  currentCafeId,
  onVenueChanged,
}: {
  meetupId: string;
  provinceCode: string;
  currentCafeId: string | null;
  onVenueChanged: () => void;
}) {
  useAppPreferences();
  const load = useCallback(
    (signal: AbortSignal) => api<MidpointDto>(`/events/${meetupId}/midpoint`, { signal }),
    [meetupId],
  );
  const { data, error, reload } = useFetch(load);
  const { pending, error: actionError, run } = useAction();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [guestName, setGuestName] = useState('');

  if (!data) return error ? <Muted>{error}</Muted> : null;
  if (!data.open) return null;

  const base = `/events/${meetupId}/midpoint`;
  const mutate = async (fn: () => Promise<unknown>, fallback: string) => {
    const ok = await run(fn, fallback);
    if (ok) reload();
    return ok;
  };

  async function save(area: Area) {
    if (!editing) return;
    const ok = await mutate(
      () =>
        editing.kind === 'self'
          ? api(`${base}/origin`, { method: 'PUT', body: area })
          : api(`${base}/origins`, {
              method: 'POST',
              body: {
                ...area,
                ...(editing.kind === 'member'
                  ? { userId: editing.userId }
                  : { guestName: guestName.trim() }),
              },
            }),
      'Không lưu được vị trí, thử lại sau',
    );
    if (!ok) return;
    setEditing(null);
    setGuestName('');
  }

  async function pickVenue({ cafe }: MidpointCandidateDto) {
    if (!(await confirmAsync(t('Chốt {name} làm địa điểm của kèo?', { name: cafe.name })))) return;
    const ok = await run(
      () =>
        api(`/events/${meetupId}`, {
          method: 'PATCH',
          body: { cafeId: cafe.id, addressLine: null },
        }),
      'Không chốt được quán, thử lại sau',
    );
    if (ok) onVenueChanged();
  }

  const picker = (
    <AreaPicker
      key={editing?.kind === 'member' ? editing.userId : editing?.kind}
      initial={editing?.kind === 'self' ? data.viewer.pin : null}
      provinceCode={provinceCode}
      pending={pending || (editing?.kind === 'guest' && !guestName.trim())}
      onSave={(area) => void save(area)}
      onCancel={() => setEditing(null)}
    />
  );

  return (
    <Box>
      <SectionTitle>{t('Tìm quán ở giữa')}</SectionTitle>
      <Muted small>
        {t(
          'Vị trí của bạn không hiện cho người khác, họ chỉ thấy quán và khoảng cách chung. Vị trí ghim cho kèo được xóa sau khi kèo kết thúc.',
        )}
      </Muted>

      <Body>
        {data.viewer.source ? t(SOURCE_TEXT[data.viewer.source]) : t('Bạn chưa chọn vị trí.')}
      </Body>
      {editing?.kind === 'self' ? (
        picker
      ) : (
        <Row>
          <Btn
            small
            variant={data.viewer.source ? 'outline' : 'primary'}
            label={data.viewer.source ? t('Đổi vị trí cho kèo này') : t('Chọn vị trí của tôi')}
            onPress={() => setEditing({ kind: 'self' })}
          />
          {data.viewer.source === 'self' ? (
            <Btn
              small
              variant="ghost"
              disabled={pending}
              label={t('Xóa vị trí ghim')}
              onPress={() =>
                void mutate(
                  () => api(`${base}/origin`, { method: 'DELETE' }),
                  'Không xóa được vị trí, thử lại sau',
                )
              }
            />
          ) : null}
        </Row>
      )}

      <Body bold>
        {t('{located}/{total} người đã có vị trí', {
          located: data.locatedCount,
          total: data.people.length,
        })}
      </Body>
      {data.people.map((person) => (
        <View key={person.key} style={{ gap: space.sm }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body>
              {person.located ? '✓' : '○'} {person.name}
            </Body>
            {person.hostOriginId ? (
              <Btn
                small
                variant="ghost"
                disabled={pending}
                label={t('Xóa vị trí đã nhập')}
                onPress={() =>
                  void mutate(
                    () => api(`${base}/origins/${person.hostOriginId}`, { method: 'DELETE' }),
                    'Không xóa được vị trí, thử lại sau',
                  )
                }
              />
            ) : data.canManage && !person.located && person.userId ? (
              <Btn
                small
                variant="outline"
                label={t('Nhập giúp')}
                onPress={() =>
                  setEditing({ kind: 'member', userId: person.userId!, name: person.name })
                }
              />
            ) : null}
          </Row>
          {editing?.kind === 'member' && editing.userId === person.userId ? picker : null}
        </View>
      ))}
      {data.canManage ? (
        editing?.kind === 'guest' ? (
          <View style={{ gap: space.sm }}>
            <TextField
              label={t('Tên khách')}
              maxLength={60}
              value={guestName}
              onChangeText={setGuestName}
            />
            {picker}
          </View>
        ) : (
          <Btn
            small
            variant="outline"
            style={{ alignSelf: 'flex-start' }}
            label={t('Thêm khách chưa có tài khoản')}
            onPress={() => setEditing({ kind: 'guest' })}
          />
        )
      ) : null}

      {data.locatedCount < MIDPOINT_MIN_ORIGINS ? (
        <Muted>{t('Cần ít nhất 2 người có vị trí để gợi ý quán.')}</Muted>
      ) : data.candidates.length === 0 ? (
        <Muted>{t('Chưa có quán nào được ghim trên bản đồ.')}</Muted>
      ) : (
        <View style={{ gap: space.md }}>
          <Muted small>
            {t('Xếp theo người phải đi xa nhất. Khoảng cách tính theo đường chim bay.')}
          </Muted>
          {data.candidates.map((candidate) => {
            const { cafe } = candidate;
            const chosen = cafe.id === currentCafeId;
            return (
              <View key={cafe.id} style={{ gap: space.xs }}>
                <TextLink to={`/cafes/${cafe.slug}`}>{cafe.name}</TextLink>
                <Muted small>{cafe.addressLine}</Muted>
                <Body>
                  {t('Xa nhất {farthest} km · trung bình {average} km', {
                    farthest: km(candidate.farthestKm),
                    average: km(candidate.averageKm),
                  })}
                  {candidate.viewerKm === null
                    ? ''
                    : ` · ${t('bạn {distance} km', { distance: km(candidate.viewerKm) })}`}
                </Body>
                <Row>
                  <Btn
                    small
                    variant={candidate.viewerVoted ? 'primary' : 'outline'}
                    disabled={pending}
                    label={t('Bình chọn ({count})', { count: candidate.votes })}
                    onPress={() =>
                      void mutate(
                        () =>
                          api(`${base}/votes/${cafe.id}`, {
                            method: candidate.viewerVoted ? 'DELETE' : 'PUT',
                          }),
                        'Không bình chọn được, thử lại sau',
                      )
                    }
                  />
                  {chosen ? (
                    <Muted>{t('Đã chốt quán này')}</Muted>
                  ) : data.canManage ? (
                    <Btn
                      small
                      variant="outline"
                      disabled={pending}
                      label={t('Chốt quán này')}
                      onPress={() => void pickVenue(candidate)}
                    />
                  ) : null}
                </Row>
              </View>
            );
          })}
        </View>
      )}
      <FormError message={actionError ?? error} />
    </Box>
  );
}
