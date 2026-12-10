import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../core/config.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(overridePath?: string): DatabaseSync {
  if (dbInstance && !overridePath) {
    return dbInstance;
  }

  const targetPath = overridePath || config.databasePath;
  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (targetPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  const schemaPath = path.resolve(process.cwd(), 'backend', 'db', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  if (!overridePath) {
    dbInstance = db;
  }
  return db;
}

export function resetDbInstanceForTesting(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
