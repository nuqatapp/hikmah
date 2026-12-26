// The tables as the local tests see them (SQLite). The REAL database is defined by supabase/migrations/.
// Change the database there first, and keep this file and drizzle/ in step for the tests.
import {sqliteTable,text,integer,primaryKey,index,uniqueIndex} from 'drizzle-orm/sqlite-core';
// Players.
export const profiles=sqliteTable('profiles',{id:text('id').primaryKey(),name:text('name').notNull(),username:text('username'),country:text('country').notNull().default(''),city:text('city').notNull().default(''),ageGroup:text('age_group').notNull().default(''),locale:text('locale').notNull().default('en'),avatar:text('avatar'),banned:integer('banned').notNull().default(0),createdAt:integer('created_at').notNull()},t=>[uniqueIndex('profiles_username').on(t.username)]);
// Small named values: the administrator, limits and health counters.
export const settings=sqliteTable('site_settings',{key:text('key').primaryKey(),value:text('value').notNull()});
// Puzzles.
export const content=sqliteTable('content',{id:text('id').primaryKey(),kind:text('kind').notNull(),locale:text('locale').notNull(),prompt:text('prompt').notNull(),answer:text('answer').notNull(),choices:text('choices').notNull().default('[]'),clues:text('clues').notNull().default('[]'),explanation:text('explanation').notNull().default(''),active:integer('active').notNull().default(1),difficulty:integer('difficulty').notNull().default(2)},t=>[index('content_kind_locale').on(t.kind,t.locale,t.active)]);
// Games. A solo game is a room with one player.
export const rooms=sqliteTable('rooms',{id:text('id').primaryKey(),code:text('code').notNull().unique(),kind:text('kind').notNull(),locale:text('locale').notNull(),mode:text('mode').notNull(),host:text('host').notNull(),status:text('status').notNull().default('waiting'),round:integer('round').notNull().default(0),total:integer('total').notNull(),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()},t=>[index('rooms_status_mode').on(t.status,t.mode)]);
// Who is in which room.
export const members=sqliteTable('members',{room:text('room').notNull().references(()=>rooms.id,{onDelete:'cascade'}),user:text('user').notNull(),joinedAt:integer('joined_at').notNull(),lastSeen:integer('last_seen').notNull(),leftAt:integer('left_at')},t=>[primaryKey({columns:[t.room,t.user]}),index('members_user').on(t.user)]);
// The puzzles dealt to a room, in order.
export const rounds=sqliteTable('rounds',{id:text('id').primaryKey(),room:text('room').notNull().references(()=>rooms.id,{onDelete:'cascade'}),number:integer('number').notNull(),contentId:text('content_id').notNull(),snapshot:text('snapshot').notNull(),startedAt:integer('started_at'),endedAt:integer('ended_at'),winner:text('winner'),outcome:text('outcome'),nonce:text('nonce')},t=>[uniqueIndex('rounds_room_number').on(t.room,t.number)]);
// What each player answered in each round.
export const attempts=sqliteTable('attempts',{id:text('id').primaryKey(),round:text('round').notNull().references(()=>rounds.id,{onDelete:'cascade'}),user:text('user').notNull(),correct:integer('correct').notNull(),answer:text('answer').notNull(),elapsed:integer('elapsed').notNull(),createdAt:integer('created_at').notNull()},t=>[uniqueIndex('attempt_round_user').on(t.round,t.user),index('attempts_user_date').on(t.user,t.createdAt)]);
// HR points, one row per change. The balance is the sum.
export const wallet=sqliteTable('wallet',{id:text('id').primaryKey(),user:text('user').notNull(),amount:integer('amount').notNull(),reason:text('reason').notNull(),createdAt:integer('created_at').notNull()},t=>[index('wallet_user').on(t.user)]);
// Problems players reported in a puzzle.
export const reports=sqliteTable('reports',{id:text('id').primaryKey(),user:text('user'),contentId:text('content_id').notNull(),message:text('message').notNull(),status:text('status').notNull().default('open'),createdAt:integer('created_at').notNull()},t=>[index('reports_status').on(t.status)]);
