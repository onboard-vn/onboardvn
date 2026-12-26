import type { GameDetailDto } from '@onboard/shared';
import { useCallback } from 'react';
import { Linking } from 'react-native';
import { api } from '../../api/client';
import { t } from '../../ui/i18n';
import { Button } from '../../ui/primitives';
import { useFetch } from '../use-fetch';

export function RulesButton({ url }: { url: string | null | undefined }) {
  if (!url) return null;
  return <Button tone="ghost" label={t('Xem luật')} onPress={() => void Linking.openURL(url)} />;
}

export function GameRulesLink({ slug }: { slug: string }) {
  const load = useCallback(
    (signal: AbortSignal) => api<GameDetailDto>(`/games/${encodeURIComponent(slug)}`, { signal }),
    [slug],
  );
  return <RulesButton url={useFetch(load).data?.rulesUrl} />;
}
