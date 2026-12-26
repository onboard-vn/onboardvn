import { bgStatsPlayUrl, type PlayDto, type ScoreTemplate } from '@onboard/shared';
import { Linking } from 'react-native';
import { Button } from '../ui/primitives';
import { scoreText } from './localization';

export function BgStatsButton({ play, template }: { play: PlayDto; template: ScoreTemplate }) {
  const send = () =>
    Linking.openURL(
      bgStatsPlayUrl({
        id: play.id,
        game: play.game,
        startedAt: play.startedAt,
        endedAt: play.endedAt,
        lowestWins: template.winRule === 'lowest',
        noPoints: template.winRule === 'objective' || template.winRule === 'none',
        players: play.players.map(({ identity, computed, role, team }) => ({
          id: identity.id,
          name: identity.displayName,
          score: computed?.total ?? null,
          rank: computed?.rank ?? null,
          winner: computed?.isWinner ?? false,
          role,
          team,
        })),
      }),
    );
  return <Button tone="ghost" label={scoreText('Gửi sang BG Stats')} onPress={() => void send()} />;
}
