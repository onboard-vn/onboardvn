import type { Area } from '@onboard/shared';
import { lazy, Suspense, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { t } from '../../ui/i18n';
import { useAppPreferences } from '../../ui/preferences';
import { space } from '../../ui/theme';
import { Btn, FormError, Muted, Row, TextField } from '../events/ui';
import { canLocate, currentPosition, searchPlaces, type FoundPlace } from '../location/find-place';
import { provinceCenter } from '../location/nearest-province';
import type { RecenterTarget } from '../my-cafes/pin-editor-map';

const PinEditorMap = lazy(() =>
  import('../map/map-widgets').then((m) => ({ default: m.CafePinEditorMap })),
);
const SEARCH_MIN_INTERVAL_MS = 1000;

function provinceTarget(code: string | undefined): RecenterTarget | null {
  const center = provinceCenter(code);
  return center && { lng: center[0], lat: center[1], zoom: 11 };
}

export function AreaPicker({
  initial = null,
  provinceCode,
  pending,
  onSave,
  onCancel,
}: {
  initial?: Area | null;
  provinceCode?: string;
  pending: boolean;
  onSave: (area: Area) => void;
  onCancel: () => void;
}) {
  useAppPreferences();
  const [picked, setPicked] = useState<Area | null>(initial);
  const [target, setTarget] = useState<RecenterTarget | null>(() =>
    initial ? null : provinceTarget(provinceCode),
  );
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoundPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastSearchAt = useRef(0);

  const choose = ({ lat, lng }: Area) => {
    setError(null);
    setPicked({ lat, lng });
    setTarget({ lat, lng, zoom: 14 });
  };

  async function search() {
    const text = query.trim();
    if (!text || Date.now() - lastSearchAt.current < SEARCH_MIN_INTERVAL_MS) return;
    lastSearchAt.current = Date.now();
    setBusy(true);
    setError(null);
    try {
      const found = await searchPlaces(text);
      setResults(found);
      if (found.length === 0) setError('Không tìm thấy khu vực này');
    } catch {
      setResults([]);
      setError('Không tìm được địa chỉ, thử lại sau');
    } finally {
      setBusy(false);
    }
  }

  async function locate() {
    setBusy(true);
    const here = await currentPosition();
    setBusy(false);
    if (here) choose(here);
    else setError('Không lấy được vị trí. Hãy cho phép truy cập vị trí hoặc chọn trên bản đồ.');
  }

  return (
    <View style={{ gap: space.sm }}>
      <TextField
        label={t('Tìm khu vực')}
        placeholder={t('Phường, đường hoặc địa điểm gần đó')}
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => void search()}
        returnKeyType="search"
      />
      <Row>
        <Btn
          small
          variant="outline"
          disabled={busy}
          label={t('Tìm')}
          onPress={() => void search()}
        />
        {canLocate() ? (
          <Btn
            small
            variant="outline"
            disabled={busy}
            label={t('Dùng vị trí hiện tại')}
            onPress={() => void locate()}
          />
        ) : null}
      </Row>
      {results.map((place) => (
        <Btn
          key={`${place.lat},${place.lng}`}
          small
          variant="outline"
          style={{ alignItems: 'flex-start' }}
          label={place.label}
          onPress={() => {
            choose(place);
            setQuery(place.label);
            setResults([]);
          }}
        />
      ))}
      <Muted small>{t('Tìm kiếm © OpenStreetMap/Nominatim')}</Muted>
      {Platform.OS === 'web' ? (
        <Suspense fallback={<ActivityIndicator />}>
          <PinEditorMap
            lat={picked?.lat ?? null}
            lng={picked?.lng ?? null}
            onPick={(lat, lng) => {
              setError(null);
              setPicked({ lat, lng });
            }}
            recenterTo={target}
          />
        </Suspense>
      ) : null}
      <Muted small>
        {picked
          ? t('Đã chọn vị trí. Chỉ khu vực khoảng 1 km được lưu, không lưu địa chỉ chính xác.')
          : t('Chỉ khu vực khoảng 1 km được lưu, không lưu địa chỉ chính xác.')}
      </Muted>
      <FormError message={error} />
      <Row>
        <Btn
          small
          disabled={pending || !picked}
          label={t('Lưu vị trí')}
          onPress={() => picked && onSave(picked)}
        />
        <Btn small variant="ghost" label={t('Đóng')} onPress={onCancel} />
      </Row>
    </View>
  );
}
