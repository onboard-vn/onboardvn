import type {
  CafeListResponse,
  CafeMapPinDto,
  GameDetailDto,
  GameListResponse,
  GameSummaryDto,
  ProvinceListResponse,
  VenueType,
} from '@onboard/shared';
import { Link, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { api } from '../../api/client';
import { Button, Chip, Heading, Hint } from '../../ui/primitives';
import { useLoad } from '../../ui/use-load';
import { themeStyles, colors, radius, space } from '../../ui/theme';
import { CafeCard } from '../cafe-card';
import { VENUE_TYPE_LABELS } from '../cafes/labels';
import { errorMessage } from '../errors';
import { inputStyle } from '../search-input';
import { TypeAhead } from '../type-ahead';
import { useSession } from '../../auth/session';
import {
  DEFAULT_PROVINCE_CODE,
  locateProvinceCode,
  provinceCenter,
} from '../location/nearest-province';
import { readStored, writeStored } from '../shelf/local-storage';

import {
  mapFiltersToParams,
  mapFiltersToQuery,
  parseMapSearchParams,
  type MapFilterValues,
} from './filters';
import { getActiveLanguage, t } from '../../ui/i18n';
import { useAppPreferences } from '../../ui/preferences';

const CafeMap = lazy(() => import('./map-widgets').then((m) => ({ default: m.CafeMap })));

const PROVINCE_KEY = 'onboard.map.province';

type Criterion = 'byog' | 'food' | 'free' | 'openNow';

const CRITERIA_CHIPS: { key: Criterion; label: string }[] = [
  { key: 'openNow', label: 'Đang mở' },
  { key: 'byog', label: 'Cho mang game tới' },
  { key: 'food', label: 'Có đồ ăn' },
  { key: 'free', label: 'Miễn phí ngồi' },
];

const PARAM_KEYS = ['province', 'game', 'venueType', 'byog', 'food', 'free', 'openNow'] as const;
const VENUE_TYPES = Object.keys(VENUE_TYPE_LABELS) as VenueType[];
const WIDE = 768;

const gameName = (g: { nameVi: string | null; nameEn: string }) =>
  getActiveLanguage() === 'en' ? g.nameEn : g.nameVi || g.nameEn;

function PinList({ pins }: { pins: CafeMapPinDto[] }) {
  useAppPreferences();
  return (
    <View style={styles.pinList}>
      {pins.map((pin) => (
        <View key={pin.slug} style={styles.pin}>
          <Link
            href={{ pathname: '/cafes/[slug]', params: { slug: pin.slug } }}
            style={styles.pinName}
          >
            {pin.name}
          </Link>
          <Hint>{t(VENUE_TYPE_LABELS[pin.venueType])}</Hint>
        </View>
      ))}
    </View>
  );
}

export function MapScreen() {
  useAppPreferences();
  const params = useLocalSearchParams<Record<string, string>>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  const [filters, setFilters] = useState<MapFilterValues>(() => parseMapSearchParams(params));
  const [showList, setShowList] = useState(false);
  const [provinceText, setProvinceText] = useState('');
  const [seeded, setSeeded] = useState(false);
  const locatedRef = useRef(false);
  const { user, loading: sessionLoading } = useSession();
  const [gameQuery, setGameQuery] = useState('');
  const [gameResults, setGameResults] = useState<GameSummaryDto[]>([]);
  const [gameError, setGameError] = useState<string | null>(null);
  const [pickedGame, setPickedGame] = useState<string | null>(null);

  const provinces = useLoad(() => api<ProvinceListResponse>('/locations/provinces'), []);
  const query = useMemo(() => mapFiltersToQuery(filters), [filters]);
  const pins = useLoad(
    filters.province ? () => api<CafeMapPinDto[]>('/cafes/map', { query }) : null,
    [query],
  );
  const listQuery = useMemo(() => {
    const { gameSlug, ...rest } = query;
    return gameSlug || !rest.province ? null : { ...rest, pageSize: '50' };
  }, [query]);
  const cafes = useLoad(
    listQuery ? () => api<CafeListResponse>('/cafes', { query: listQuery }) : null,
    [listQuery],
  );
  const initialGame = useLoad(
    filters.gameSlug && !pickedGame
      ? () => api<GameDetailDto>(`/games/${encodeURIComponent(filters.gameSlug!)}`)
      : null,
    [filters.gameSlug, pickedGame],
  );
  const selectedGameName = pickedGame ?? (initialGame.data ? gameName(initialGame.data) : null);

  const provinceOptions = useMemo(
    () => (provinces.data?.items ?? []).map((p) => ({ id: p.slug, label: p.name })),
    [provinces.data],
  );

  if (!seeded && provinces.data) {
    setSeeded(true);
    const initial = provinces.data.items.find((p) => p.slug === filters.province);
    if (initial) setProvinceText(initial.name);
  }

  const apply = (next: MapFilterValues) => {
    setFilters(next);
    const urlParams = Object.fromEntries(mapFiltersToParams(next).entries());
    router.setParams(
      Object.fromEntries(PARAM_KEYS.map((k) => [k, urlParams[k]])) as Record<string, string>,
    );
  };

  const provinceList = provinces.data?.items;
  const needsProvince = !filters.province && !!provinceList && !sessionLoading;
  useEffect(() => {
    if (!needsProvince || !provinceList || locatedRef.current) return;
    locatedRef.current = true;
    const saved = provinceList.find((p) => p.slug === readStored(PROVINCE_KEY));
    void (
      saved
        ? Promise.resolve(saved.code)
        : user?.provinceCode
          ? Promise.resolve(user.provinceCode)
          : locateProvinceCode()
    ).then((code) => {
      const home =
        provinceList.find((p) => p.code === code) ??
        provinceList.find((p) => p.code === DEFAULT_PROVINCE_CODE);
      if (!home) return;
      setProvinceText(home.name);
      apply({ ...filters, province: home.slug });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsProvince]);

  const searchGames = async () => {
    const q = gameQuery.trim();
    if (!q) {
      setGameResults([]);
      return;
    }
    try {
      const res = await api<GameListResponse>('/games', { query: { q, pageSize: 8 } });
      setGameResults(res.items);
      setGameError(null);
    } catch (e) {
      setGameError(errorMessage(e));
    }
  };

  const pinItems = pins.data ?? [];
  const fitToPins = pinItems.length > 0;
  const center =
    provinceCenter(provinceList?.find((p) => p.slug === filters.province)?.code) ?? undefined;

  const panel = (
    <View style={styles.panel}>
      <Heading>{t('Bản đồ quán')}</Heading>

      {provinceOptions.length > 0 ? (
        <TypeAhead
          label={t('Tỉnh/thành')}
          placeholder={t('Gõ để tìm tỉnh/thành...')}
          options={provinceOptions}
          text={provinceText}
          onTextChange={setProvinceText}
          onSelect={(province) => {
            if (!province) return;
            writeStored(PROVINCE_KEY, province);
            apply({ ...filters, province });
          }}
        />
      ) : null}

      <View style={styles.field}>
        <Text style={styles.label}>{t('Loại địa điểm')}</Text>
        <View style={styles.chips}>
          {VENUE_TYPES.map((venueType) => (
            <Chip
              key={venueType}
              label={t(VENUE_TYPE_LABELS[venueType])}
              selected={filters.venueType === venueType}
              onPress={() =>
                apply({
                  ...filters,
                  venueType: filters.venueType === venueType ? undefined : venueType,
                })
              }
            />
          ))}
        </View>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>{t('Có game')}</Text>
        {selectedGameName ? (
          <View style={styles.picked}>
            <Text style={styles.pickedName}>{selectedGameName}</Text>
            <Text
              accessibilityRole="button"
              style={styles.clear}
              onPress={() => {
                setPickedGame(null);
                apply({ ...filters, gameSlug: undefined });
              }}
            >
              {t('Xoá')}
            </Text>
          </View>
        ) : (
          <View style={styles.searchRow}>
            <TextInput
              style={[inputStyle, styles.searchInput]}
              value={gameQuery}
              onChangeText={setGameQuery}
              onSubmitEditing={() => void searchGames()}
              placeholder={t('Tên game...')}
              placeholderTextColor={colors.muted}
              accessibilityLabel={t('Có game')}
              returnKeyType="search"
            />
            <Button label={t('Tìm')} onPress={() => void searchGames()} />
          </View>
        )}
        {gameError ? <Text style={styles.error}>{gameError}</Text> : null}
        {gameResults.map((g) => (
          <Text
            key={g.slug}
            accessibilityRole="button"
            style={styles.result}
            onPress={() => {
              setPickedGame(gameName(g));
              setGameResults([]);
              setGameQuery('');
              apply({ ...filters, gameSlug: g.slug });
            }}
          >
            {gameName(g)}
          </Text>
        ))}
      </View>

      <View style={styles.chips}>
        {CRITERIA_CHIPS.map(({ key, label }) => (
          <Chip
            key={key}
            label={t(label)}
            selected={Boolean(filters[key])}
            onPress={() => apply({ ...filters, [key]: !filters[key] || undefined })}
          />
        ))}
      </View>

      {!wide ? (
        <Button
          label={showList ? t('Xem bản đồ') : t('Xem danh sách')}
          tone="ghost"
          onPress={() => setShowList((v) => !v)}
        />
      ) : null}

      {pins.loading ? <Hint>{t('Đang tải…')}</Hint> : null}
      {pins.error ? (
        <View style={styles.field}>
          <Text style={styles.error}>{t('Không tải được ghim bản đồ.')}</Text>
          <Button label={t('Thử lại')} tone="ghost" onPress={pins.reload} />
        </View>
      ) : null}
      {pinItems.length === 0 && !pins.loading && !pins.error ? (
        <Hint>
          {t(
            'Chưa có quán nào được ghim trên bản đồ với bộ lọc này. Đội ngũ và chủ quán đang ghim dần\n          vị trí — danh sách quán vẫn có cả quán chưa ghim.',
          )}
        </Hint>
      ) : null}
      {wide || showList ? (
        listQuery ? (
          <View style={styles.field}>
            <Text style={styles.label}>
              {t('Danh sách quán')}
              {cafes.data ? ` (${cafes.data.total})` : ''}
            </Text>
            {cafes.loading ? <Hint>{t('Đang tải…')}</Hint> : null}
            {cafes.error ? (
              <Text style={styles.error}>{t('Không tải được danh sách quán.')}</Text>
            ) : null}
            {cafes.data?.items.length === 0 ? (
              <Hint>{t('Không có quán nào khớp bộ lọc.')}</Hint>
            ) : null}
            {cafes.data?.items.map((c) => (
              <CafeCard key={c.id} cafe={c} />
            ))}
          </View>
        ) : pinItems.length > 0 ? (
          <View style={styles.field}>
            <Text style={styles.label}>
              {t('Quán có game này ({count})', { count: pinItems.length })}
            </Text>
            <PinList pins={pinItems} />
          </View>
        ) : null
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Bản đồ quán' }} />
      {wide ? (
        <View style={styles.row}>
          <ScrollView style={styles.sidebar} keyboardShouldPersistTaps="handled">
            {panel}
          </ScrollView>
          <View style={styles.mapBox}>
            <Suspense fallback={<ActivityIndicator />}>
              <CafeMap pins={pinItems} fitToPins={fitToPins} center={center} />
            </Suspense>
          </View>
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled">
          {panel}
          {showList ? null : (
            <View style={styles.mapBoxNarrow}>
              <Suspense fallback={<ActivityIndicator />}>
                <CafeMap pins={pinItems} fitToPins={fitToPins} center={center} />
              </Suspense>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = themeStyles(() =>
  StyleSheet.create({
    screen: { flex: 1 },
    row: { flex: 1, flexDirection: 'row' },
    sidebar: { width: 320, flexGrow: 0, borderRightWidth: 1, borderRightColor: colors.border },
    mapBox: { flex: 1, minHeight: 320 },
    mapBoxNarrow: { height: 420 },
    panel: { padding: space.lg, gap: space.md },
    field: { gap: space.xs },
    label: { fontSize: 13, fontWeight: '600', color: colors.muted },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    searchRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
    searchInput: { flex: 1 },
    picked: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius,
      paddingHorizontal: space.md,
      paddingVertical: 8,
      backgroundColor: colors.card,
    },
    pickedName: { color: colors.text, flex: 1 },
    clear: { color: colors.muted, fontSize: 12 },
    result: { color: colors.primary, paddingVertical: 4 },
    error: { color: colors.danger, fontSize: 13 },
    pinList: { gap: space.sm },
    pin: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      padding: space.sm,
      backgroundColor: colors.card,
    },
    pinName: { fontWeight: '600', color: colors.text },
  }),
);
