import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Open only during the short local transaction. No SQLite handle survives a
// service stop or locks the backup/replacement path on Windows.
export function withReceiptIndex<T>(directory: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path.join(directory, 'receipts.sqlite'));
  try {
    db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, entry TEXT NOT NULL) WITHOUT ROWID');
    return work(db);
  } finally { db.close(); }
}
