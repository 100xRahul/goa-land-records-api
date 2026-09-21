import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { Context, Layer } from "effect"

const dataDir = () => path.join(process.cwd(), "data")

const dbPath = () => path.join(dataDir(), "ror-desk.sqlite")

export const mediaDir = () => path.join(dataDir(), "media")

const SCHEMA = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  clerk_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  messages_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`

type GlobalSqlite = typeof globalThis & {
  rorDeskDb?: DatabaseSync
}

const openDb = (): DatabaseSync => {
  const globalSqlite: GlobalSqlite = globalThis

  if (globalSqlite.rorDeskDb) {
    return globalSqlite.rorDeskDb
  }

  mkdirSync(dataDir(), { recursive: true })
  mkdirSync(mediaDir(), { recursive: true })

  const db = new DatabaseSync(dbPath())

  db.exec(SCHEMA)
  globalSqlite.rorDeskDb = db

  return db
}

export class Sqlite extends Context.Service<
  Sqlite,
  {
    readonly db: DatabaseSync
  }
>()("Sqlite") {
  static readonly layer = Layer.sync(Sqlite, () => Sqlite.of({ db: openDb() }))
}
