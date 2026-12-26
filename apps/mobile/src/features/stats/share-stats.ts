import type { PlayStatsDto } from '@onboard/shared';
import { Platform, Share } from 'react-native';
import { t } from '../../ui/i18n';
import { formatHours, headlineStats, shareText, statsTitle } from './stats-text';

const WIDTH = 1080;
const HEIGHT = 1350;
const MARGIN = 72;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const INK = '#1c1917';
const MUTED = '#6b6259';
const PRIMARY = '#0f766e';

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

async function renderStatsImage(stats: PlayStatsDto): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');

  const text = (value: string, x: number, y: number, size: number, color: string, weight = 400) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  };

  ctx.fillStyle = '#faf7f0';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = PRIMARY;
  ctx.fillRect(0, 0, WIDTH, 190);
  text(statsTitle(stats.year), MARGIN, 118, 60, '#ffffff', 800);

  const columnWidth = (WIDTH - MARGIN * 2) / 3;
  headlineStats(stats).forEach(({ label, value }, index) => {
    const x = MARGIN + (index % 3) * columnWidth;
    const y = 300 + Math.floor(index / 3) * 165;
    text(value, x, y, 60, INK, 800);
    text(label, x, y + 44, 30, MUTED);
  });

  text(t('Chơi nhiều nhất'), MARGIN, 840, 38, INK, 800);
  const games = stats.topGames.slice(0, 5);
  const longest = Math.max(1, ...games.map((game) => game.minutes));
  games.forEach((game, index) => {
    const y = 905 + index * 78;
    const hours = formatHours(game.minutes);
    text(hours, 0, -100, 30, MUTED);
    const hoursWidth = ctx.measureText(hours).width;
    text(hours, WIDTH - MARGIN - hoursWidth, y, 30, MUTED);
    ctx.font = `600 32px ${FONT}`;
    const name = fitText(ctx, game.name, WIDTH - MARGIN * 2 - hoursWidth - 32);
    text(name, MARGIN, y, 32, INK, 600);
    ctx.fillStyle = '#e7e1d6';
    ctx.fillRect(MARGIN, y + 16, WIDTH - MARGIN * 2, 10);
    ctx.fillStyle = PRIMARY;
    ctx.fillRect(MARGIN, y + 16, ((WIDTH - MARGIN * 2) * game.minutes) / longest, 10);
  });

  text('OnBoardVN', MARGIN, HEIGHT - 40, 30, PRIMARY, 800);

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty image'))), 'image/png'),
  );
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function shareStats(stats: PlayStatsDto): Promise<void> {
  if (Platform.OS !== 'web') {
    await Share.share({ message: shareText(stats) });
    return;
  }
  const blob = await renderStatsImage(stats);
  const name = `onboard-${stats.year ?? 'all'}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (!navigator.canShare?.({ files: [file] })) return download(blob, name);
  try {
    await navigator.share({ files: [file], title: statsTitle(stats.year) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    download(blob, name);
  }
}
