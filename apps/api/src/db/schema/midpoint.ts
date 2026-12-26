import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth.js';
import { cafes } from './cafes.js';
import { meetups } from './meetups.js';

export const userAreas = pgTable('user_areas', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  lat: numeric({ precision: 9, scale: 6, mode: 'number' }).notNull(),
  lng: numeric({ precision: 9, scale: 6, mode: 'number' }).notNull(),
  updatedAt: timestamp({ withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const meetupOrigins = pgTable(
  'meetup_origins',
  {
    id: uuid().primaryKey().defaultRandom(),
    meetupId: uuid()
      .notNull()
      .references(() => meetups.id, { onDelete: 'cascade' }),
    userId: text().references(() => users.id, { onDelete: 'cascade' }),
    guestName: text(),
    enteredBy: text({ enum: ['self', 'host'] }).notNull(),
    lat: numeric({ precision: 9, scale: 6, mode: 'number' }).notNull(),
    lng: numeric({ precision: 9, scale: 6, mode: 'number' }).notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'meetup_origins_person_chk',
      sql`(${table.userId} is null) <> (${table.guestName} is null)`,
    ),
    uniqueIndex('meetup_origins_user_uidx').on(table.meetupId, table.userId, table.enteredBy),
  ],
);

export const meetupCafeVotes = pgTable(
  'meetup_cafe_votes',
  {
    meetupId: uuid()
      .notNull()
      .references(() => meetups.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    cafeId: uuid()
      .notNull()
      .references(() => cafes.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.meetupId, table.userId, table.cafeId] }),
    index('meetup_cafe_votes_cafe_id_idx').on(table.cafeId),
  ],
);
