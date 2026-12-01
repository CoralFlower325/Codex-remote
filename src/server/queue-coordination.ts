import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Only Remote ownership/intent identifiers are durable; queue contents and
// consumption remain native. Missing/unreadable coordination fails closed.
export interface QueueCoordination {
  watch(id: string): void;
  forget(id: string): void;
  watched(after: string): string[];
  claim(thread: string, id: string): boolean;
  held(thread: string, id: string): boolean;
  releaseRejected(thread: string, id: string): void;
  cleaned(thread: string, id: string): boolean;
  markCleaned(thread: string, id: string): void;
  rememberInput(thread: string, clientId: string): void;
  ownsInput(thread: string, clientId: string): boolean;
}

export class QueueStore implements QueueCoordination {
  constructor(private readonly directory: string) {}
  private run<T>(work: (db: DatabaseSync) => T): T {
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(path.join(this.directory, 'queue.sqlite'));
    try {
      db.exec(`PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000;
        CREATE TABLE IF NOT EXISTS watches(id TEXT PRIMARY KEY) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS claims(thread TEXT, id TEXT, PRIMARY KEY(thread,id)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS cleaned(thread TEXT, id TEXT, PRIMARY KEY(thread,id)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS inputs(thread TEXT, id TEXT, PRIMARY KEY(thread,id)) WITHOUT ROWID;`);
      return work(db);
    } finally { db.close(); }
  }
  watch(id: string) { this.run(db => db.prepare('INSERT OR IGNORE INTO watches VALUES (?)').run(id)); }
  forget(id: string) { this.run(db => db.prepare('DELETE FROM watches WHERE id=?').run(id)); }
  watched(after: string) { return this.run(db => db.prepare('SELECT id FROM watches WHERE id>? ORDER BY id LIMIT 32')
    .all(after).map(row => String(row.id))); }
  claim(thread: string, id: string) { return this.run(db => Number(db.prepare('INSERT OR IGNORE INTO claims VALUES (?,?)')
    .run(thread,id).changes) === 1); }
  releaseRejected(thread: string, id: string) {
    this.run(db => db.prepare('DELETE FROM claims WHERE thread=? AND id=?').run(thread,id));
  }
  held(thread: string, id: string) { return this.run(db => Boolean(db.prepare('SELECT 1 FROM claims WHERE thread=? AND id=?').get(thread,id))); }
  cleaned(thread: string, id: string) { return this.run(db => Boolean(db.prepare('SELECT 1 FROM cleaned WHERE thread=? AND id=?').get(thread,id))); }
  markCleaned(thread: string, id: string) { this.run(db => db.prepare('INSERT OR IGNORE INTO cleaned VALUES (?,?)').run(thread,id)); }
  rememberInput(thread: string, id: string) {
    this.run(db => {
      // Persist observation and ownership together before sending the native add.
      // Closing without COMMIT rolls both back, including on a storage error.
      db.exec('BEGIN IMMEDIATE');
      db.prepare('INSERT OR IGNORE INTO watches VALUES (?)').run(thread);
      db.prepare('INSERT OR IGNORE INTO inputs VALUES (?,?)').run(thread,id);
      db.exec('COMMIT');
    });
  }
  ownsInput(thread: string, id: string) { return this.run(db => Boolean(db.prepare('SELECT 1 FROM inputs WHERE thread=? AND id=?').get(thread,id))); }
  heldPage(thread: string, ids: string[]): Set<string> {
    if (!ids.length) return new Set();
    return this.run(db => new Set(db.prepare(`SELECT id FROM claims WHERE thread=? AND id IN (${ids.map(() => '?').join(',')})`)
      .all(thread,...ids).map(row => String(row.id))));
  }
}
