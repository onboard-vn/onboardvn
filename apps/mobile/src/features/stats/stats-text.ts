import type { PlayStatsDto } from '@onboard/shared';
import { getActiveLanguage, t } from '../../ui/i18n';

export const formatNumber = (value: number) =>
  value.toLocaleString(getActiveLanguage() === 'en' ? 'en-US' : 'vi-VN');

export const formatHours = (minutes: number) =>
  minutes > 0 && minutes < 60
    ? t('{count} phút', { count: minutes })
    : t('{count} giờ', { count: formatNumber(Math.round(minutes / 60)) });

export const statsTitle = (year: number | null) =>
  year === null ? t('Board game của tôi') : t('Board game năm {year}', { year });

export const headlineStats = (stats: PlayStatsDto) => [
  { label: t('Ván'), value: formatNumber(stats.plays) },
  { label: t('Game'), value: formatNumber(stats.games) },
  { label: t('Thời gian chơi'), value: formatHours(stats.minutes) },
  { label: 'H-index', value: formatNumber(stats.hIndex) },
  { label: t('Người chơi cùng'), value: formatNumber(stats.players) },
  { label: t('Địa điểm'), value: formatNumber(stats.locations) },
  { label: t('Game mới'), value: formatNumber(stats.newGames) },
  { label: t('Ngày có chơi'), value: formatNumber(stats.days) },
  { label: t('Ván thắng'), value: formatNumber(stats.wins) },
];

export const shareText = (stats: PlayStatsDto) =>
  [
    statsTitle(stats.year),
    ...headlineStats(stats).map(({ label, value }) => `${label}: ${value}`),
    'OnBoardVN',
  ].join('\n');
