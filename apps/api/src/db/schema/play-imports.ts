import type { ImportedPlayer } from '@onboard/shared';
import {
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth.js';

export const importedPlays = pgTable(
  'imported_plays',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: text({ enum: ['bgstats', 'bgg'] }).notNull(),
    sourcePlayId: text().notNull(),
    bggPlayId: integer(),
    gameName: text().notNull(),
    gameBggId: integer(),
    releaseYear: smallint(),
    playedAt: timestamp({ withTimezone: true }).notNull(),
    durationMinutes: integer(),
    quantity: smallint().default(1).notNull(),
    location: text(),
    players: jsonb().$type<ImportedPlayer[]>().default([]).notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('imported_plays_user_source_uidx').on(
      table.userId,
      table.source,
      table.sourcePlayId,
    ),
    index('imported_plays_user_played_idx').on(table.userId, table.playedAt),
  ],
);

export const bggPlaySyncs = pgTable('bgg_play_syncs', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  bggUsername: text().notNull(),
  status: text({ enum: ['idle', 'running', 'failed'] }).notNull(),
  startedAt: timestamp({ withTimezone: true }).notNull(),
  lastSyncedAt: timestamp({ withTimezone: true }),
  error: text(),
});
