import type { Area, MyAreaDto } from '@onboard/shared';
import { useCallback, useState } from 'react';
import { api } from '../../api/client';
import { t } from '../../ui/i18n';
import { useAppPreferences } from '../../ui/preferences';
import { Card, Heading, Hint } from '../../ui/primitives';
import { Btn, FormError, Row, useAction } from '../events/ui';
import { useFetch } from '../use-fetch';
import { AreaPicker } from './area-picker';

export function MyAreaCard({ provinceCode }: { provinceCode?: string }) {
  useAppPreferences();
  const load = useCallback((signal: AbortSignal) => api<MyAreaDto>('/me/area', { signal }), []);
  const { data, error, reload } = useFetch(load);
  const action = useAction();
  const [editing, setEditing] = useState(false);

  async function save(area: Area) {
    const ok = await action.run(
      () => api('/me/area', { method: 'PUT', body: area }),
      'Không lưu được vị trí, thử lại sau',
    );
    if (!ok) return;
    setEditing(false);
    reload();
  }

  async function remove() {
    const ok = await action.run(
      () => api('/me/area', { method: 'DELETE' }),
      'Không xóa được vị trí, thử lại sau',
    );
    if (ok) reload();
  }

  return (
    <Card>
      <Heading>{t('Khu vực của tôi')}</Heading>
      <Hint>
        {t(
          'Dùng để gợi ý quán ở giữa trong các kèo bạn tham gia. Người khác không thấy khu vực này.',
        )}
      </Hint>
      {data?.area ? <Hint>{t('Đã lưu khu vực.')}</Hint> : null}
      {editing ? (
        <AreaPicker
          initial={data?.area}
          provinceCode={provinceCode}
          pending={action.pending}
          onSave={(area) => void save(area)}
          onCancel={() => setEditing(false)}
        />
      ) : data ? (
        <Row>
          <Btn
            small
            variant="outline"
            label={data.area ? t('Đổi khu vực') : t('Chọn khu vực')}
            onPress={() => setEditing(true)}
          />
          {data.area ? (
            <Btn
              small
              variant="ghost"
              disabled={action.pending}
              label={t('Xóa khu vực')}
              onPress={() => void remove()}
            />
          ) : null}
        </Row>
      ) : null}
      <FormError message={action.error ?? error} />
    </Card>
  );
}
