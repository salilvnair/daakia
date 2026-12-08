/**
 * Core SQLite storage layer for Daakia — powered by sql.js (WASM).
 * Zero native compilation required. Same SQL, portable across all platforms.
 * Graceful degradation if init fails.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as vscode from 'vscode';

type SqlJsDatabase = import('sql.js').Database;

// Module state
let _db: SqlJsDatabase | null = null;
let _sqliteOk = false;
let _sqliteError: string | undefined;
let _dbPath = '';
let _extensionPath = '';
let _saveTimer: ReturnType<typeof setTimeout> | null = null;
let _SQL: { Database: new (data?: ArrayLike<number> | Buffer | null) => SqlJsDatabase } | null = null;

/*
  ── One file, more than one Daakia ──

  sql.js keeps the whole database in memory and every save writes the whole
  file. The VS Code extension and the browser build's local server both open
  ~/.salilvnair/daakia-vsce/db/daakia.db, each with its own in-memory copy.
  Before this, the last one to save won outright: a window that had loaded
  the file an hour earlier wrote that hour-old copy back over everything the
  other had done since. Workspaces vanished with their collections and
  history, and nothing said so.

  Now each process remembers the file as it last saw it (mtime and size,
  taken right after it loads or writes). When somebody else writes, the
  watcher reloads from disk, so this process builds on their data rather
  than on a stale copy. If a save finds the file changed underneath it —
  both sides wrote in the same moment — it does not overwrite: its copy goes
  to a conflict file next to the database, the disk version is reloaded,
  and the UI is told. Nothing is dropped without a file to recover it from.
*/
interface DiskStamp { mtimeMs: number; size: number }
let _diskStamp: DiskStamp | null = null;
let _watching = false;

export type DbReloadReason = 'external' | 'conflict';
export interface DbReloadEvent {
  reason: DbReloadReason;
  /** Where this process's copy was kept before the reload. */
  backupPath?: string;
}
const _reloadListeners = new Set<(e: DbReloadEvent) => void>();

let _lastExternalToast = 0;

/**
 * What to tell the person, for a reload — shared so the extension panel and the
 * browser build say the same thing. A conflict always says so: a change made
 * here was set aside. A plain "another window changed it" is said at most once
 * a minute, because two windows in use at once would otherwise toast on
 * every save.
 */
export function describeDbReload(e: DbReloadEvent): { toastType: 'warning' | 'info'; message: string } | undefined {
  const kept = e.backupPath ? path.basename(e.backupPath) : undefined;
  if (e.reason === 'conflict') {
    return {
      toastType: 'warning',
      message: 'Another Daakia window (VS Code or the browser build) saved at the same moment. Its version was kept'
        + (kept ? `; the change you just made here was set aside in ${kept}, next to the database.` : '.'),
    };
  }
  const now = Date.now();
  if (now - _lastExternalToast < 60_000) return undefined;
  _lastExternalToast = now;
  return { toastType: 'info', message: 'Daakia data was changed in another window (VS Code or the browser build). Showing the latest.' };
}

/** Told whenever the in-memory database is replaced from disk. Returns an unsubscribe. */
export function onDbReloaded(listener: (e: DbReloadEvent) => void): () => void {
  _reloadListeners.add(listener);
  return () => { _reloadListeners.delete(listener); };
}

function _stamp(): DiskStamp | null {
  try {
    const s = fs.statSync(_dbPath);
    return { mtimeMs: s.mtimeMs, size: s.size };
  } catch {
    return null;
  }
}

/** Has somebody other than this process written the file since we last read or wrote it? */
function _changedOnDisk(): boolean {
  const now = _stamp();
  if (!now || !_diskStamp) return false;
  return now.mtimeMs !== _diskStamp.mtimeMs || now.size !== _diskStamp.size;
}

/** Pragmas, migrations and schema — everything an opened database needs, first open or reload. */
function _prepare(db: SqlJsDatabase): void {
  db.run('PRAGMA journal_mode = WAL');
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA synchronous = NORMAL');
  db.run('PRAGMA foreign_keys = ON');

  const hasCollectionsTable = _tableExists(db, 'collections');
  // Run migrations for existing databases before any schema statements that
  // depend on newly added columns such as collections.parent_id.
  if (hasCollectionsTable) _runMigrations(db);
  // Create tables and indexes.
  _createSchema(db);
  if (!hasCollectionsTable) _runMigrations(db);
}

/** Keep this process's copy beside the database before replacing it. */
function _backup(suffix: string): string | undefined {
  if (!_db) return undefined;
  const target = `${_dbPath}.${suffix}`;
  try {
    fs.writeFileSync(target, Buffer.from(_db.export()));
    return target;
  } catch (e) {
    console.error('[daakia] Could not keep a copy before reloading the database:', e);
    return undefined;
  }
}

/** Replace the in-memory database with what is on disk now, and say so. */
function _reloadFromDisk(event: DbReloadEvent): void {
  if (!_SQL) return;
  try {
    const bytes = fs.readFileSync(_dbPath);
    /* A file caught mid-write by an older Daakia (which writes in place) is
       empty or cut short. Loading it would replace good data with nothing;
       leave things as they are and let the next change retry. */
    if (bytes.length === 0) return;
    const next = new _SQL.Database(bytes);
    next.exec('SELECT count(*) FROM sqlite_master');
    _prepare(next);
    const previous = _db;
    _db = next;
    _diskStamp = _stamp();
    try { previous?.close(); } catch { /* already gone */ }
    console.warn(`[daakia] Database reloaded (${event.reason}) — another Daakia window changed ${_dbPath}.`
      + (event.backupPath ? ` This window's copy was kept at ${event.backupPath}.` : ''));
    for (const listener of _reloadListeners) {
      try { listener(event); } catch (e) { console.error('[daakia] db reload listener failed:', e); }
    }
  } catch (e) {
    console.error('[daakia] Could not reload the database from disk:', e);
  }
}

/**
 * The file changed and it was not us. With nothing of ours waiting to be
 * saved, their version is simply newer: reload it, keeping ours as
 * `.before-reload` — which is the only copy left of our last saves if the
 * other side was an older Daakia that wrote a stale snapshot. With a save
 * pending, both of us changed it: that is a conflict.
 */
export function _checkForExternalChange(): void {
  if (!_db || !_changedOnDisk()) return;
  if (_saveTimer) {
    clearTimeout(_saveTimer);
    _saveTimer = null;
    _resolveConflict();
    return;
  }
  _reloadFromDisk({ reason: 'external', backupPath: _backup('before-reload') });
}

/** Both sides changed it: theirs stays on disk, ours goes to a conflict file, and we reload. */
function _resolveConflict(): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  _reloadFromDisk({ reason: 'conflict', backupPath: _backup(`conflict-${stamp}`) });
}

/** Poll the file (fs.watch is unreliable for rewrite-in-place on Windows and network drives). */
function _watchForOtherWriters(): void {
  if (_watching || !_dbPath) return;
  _watching = true;
  fs.watchFile(_dbPath, { interval: 1000, persistent: false }, () => _checkForExternalChange());
}

/** Testing seam: save now, the way the debounce would. */
export function _saveNowForTest(): void {
  if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
  _saveToDisk();
}

function _stopWatching(): void {
  if (!_watching) return;
  fs.unwatchFile(_dbPath);
  _watching = false;
}

// ────────────────────── Initialization ──────────────────────

export async function initDb(extensionPath: string): Promise<void> {
  _extensionPath = extensionPath;
  // `daakia.dbPath` setting, then DAAKIA_TEST_DB_PATH (used by the e2e test harness to
  // isolate its database from the developer's real one), then the default location.
  const configuredPath = vscode.workspace.getConfiguration('daakia').get<string>('dbPath')?.trim()
    || process.env.DAAKIA_TEST_DB_PATH
    || '';
  _dbPath = configuredPath || path.join(os.homedir(), '.salilvnair', 'daakia-vsce', 'db', 'daakia.db');

  try {
    fs.mkdirSync(path.dirname(_dbPath), { recursive: true });
    _removeStaleTempFiles();

    // Load sql.js with the WASM binary from the extension's dist folder
    const wasmPath = path.join(extensionPath, 'dist', 'sql-wasm.wasm');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const initSqlJs = require('sql.js') as typeof import('sql.js').default;

    const SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });
    _SQL = SQL;

    // Load existing DB from disk or create new
    if (fs.existsSync(_dbPath)) {
      _db = new SQL.Database(fs.readFileSync(_dbPath));
    } else {
      _db = new SQL.Database();
    }
    _diskStamp = _stamp();

    _prepare(_db);

    // Seed AI feature flags (idempotent — inserts missing keys, migrates old JSON blob).
    seedAiFeatureDefaults();

    // Initial save
    _saveToDisk();
    _watchForOtherWriters();

    _sqliteOk = true;
    _sqliteError = undefined;
  } catch (err: unknown) {
    _sqliteOk = false;
    _sqliteError = err instanceof Error ? err.message : String(err);
    _db = null;
    console.error('[daakia] SQLite init failed:', _sqliteError);
  }
}

export function getSqliteStatus(): { ok: boolean; error?: string } {
  return { ok: _sqliteOk, error: _sqliteError };
}

/**
 * The live handle, for modules that own their own tables.
 *
 * db.ts is 2000 lines already; a feature with its own table is better off in
 * its own file than appended here. Returns undefined before init and after a
 * failed open, which every caller has to handle anyway.
 */
export function getDb(): SqlJsDatabase | undefined {
  return _db ?? undefined;
}

/** Queue a write to disk. Same debounce every mutation in here uses. */
export function scheduleSave(): void {
  _scheduleSave();
}

export function getDbPath(): string {
  return _dbPath;
}

export function getExtensionPath(): string {
  return _extensionPath;
}

export function getRawDb(): SqlJsDatabase | null {
  return _db;
}

export function closeDb(): void {
  _stopWatching();
  if (_saveTimer) {
    clearTimeout(_saveTimer);
    _saveTimer = null;
  }
  if (_db) {
    _saveToDisk();
    _db.close();
    _db = null;
    _sqliteOk = false;
  }
  _diskStamp = null;
}

// ────────────────────── Persistence ──────────────────────

/*
  Anyone who wants to know that something was written — Git Sync's "once edits
  settle" schedule does. Called on every mutation, before the debounce, so a
  listener sees each burst start; it is up to the listener to debounce again.
*/
const _writeListeners = new Set<() => void>();
export function onDbWrite(listener: () => void): () => void {
  _writeListeners.add(listener);
  return () => { _writeListeners.delete(listener); };
}

/** Debounced save — writes the full DB to disk after 500ms of inactivity */
function _scheduleSave(): void {
  for (const l of _writeListeners) { try { l(); } catch { /* a listener never stops a save */ } }
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => { _saveTimer = null; _saveToDisk(); }, 500);
}

/**
 * Write the whole database — unless another Daakia wrote the file since we
 * last saw it, in which case overwriting would throw their changes away.
 * Then ours goes to a conflict file and theirs is reloaded (see above).
 */
function _saveToDisk(): void {
  if (!_db) return;
  if (_changedOnDisk()) {
    _resolveConflict();
    return;
  }
  try {
    _writeAtomically(_dbPath, Buffer.from(_db.export()));
    _diskStamp = _stamp();
  } catch (e) {
    console.error('[daakia] Failed to save DB:', e);
  }
}

/**
 * Write beside the file, then rename over it.
 *
 * writeFileSync truncates first and fills after, so for a moment the database
 * is zero bytes — and another Daakia reading it then (which is exactly what
 * the reload above does) would load an empty file. A rename swaps the whole
 * file at once. If the rename is refused (Windows, while another process has
 * the file open for a read), the plain write is the fallback.
 */
/** A process killed between writing its temp file and renaming it leaves the temp behind. */
function _removeStaleTempFiles(): void {
  const dir = path.dirname(_dbPath);
  const prefix = `${path.basename(_dbPath)}.tmp-`;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith(prefix)) continue;
      const full = path.join(dir, name);
      /* Old ones only: a minute is far longer than any save takes, so this
         cannot pull a temp file out from under another Daakia mid-write. */
      if (Date.now() - fs.statSync(full).mtimeMs > 60_000) fs.rmSync(full, { force: true });
    }
  } catch { /* housekeeping only */ }
}

function _writeAtomically(target: string, data: Buffer): void {
  const temp = `${target}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(temp, data);
    fs.renameSync(temp, target);
  } catch {
    try { fs.rmSync(temp, { force: true }); } catch { /* nothing to clean */ }
    fs.writeFileSync(target, data);
  }
}

function _tableExists(db: SqlJsDatabase, tableName: string): boolean {
  const stmt = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1");
  stmt.bind([tableName]);
  const exists = stmt.step();
  stmt.free();
  return exists;
}

// ────────────────────── Schema ──────────────────────

function _createSchema(db: SqlJsDatabase): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS kv (
      collection TEXT NOT NULL,
      id         TEXT NOT NULL,
      data       TEXT NOT NULL,
      PRIMARY KEY (collection, id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS request_history (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id    TEXT,
      method        TEXT    NOT NULL,
      url           TEXT    NOT NULL,
      status        INTEGER,
      status_text   TEXT,
      response_time INTEGER,
      response_size INTEGER,
      request_data  TEXT,
      response_data TEXT,
      protocol      TEXT    NOT NULL DEFAULT 'rest',
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_history_created ON request_history(created_at DESC)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_history_method  ON request_history(method)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_history_protocol ON request_history(protocol)`);

  _createWorkspacesTable(db);

  // ── Collections table ──
  db.run(`
    CREATE TABLE IF NOT EXISTS collections (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      parent_id  TEXT REFERENCES collections(id) ON DELETE CASCADE,
      protocol   TEXT NOT NULL DEFAULT 'rest',
      data       TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_collections_parent ON collections(parent_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_collections_protocol ON collections(protocol)`);

  // ── Collection requests table ──
  db.run(`
    CREATE TABLE IF NOT EXISTS collection_requests (
      id            TEXT PRIMARY KEY,
      collection_id TEXT NOT NULL,
      name          TEXT NOT NULL,
      method        TEXT NOT NULL DEFAULT 'GET',
      url           TEXT NOT NULL DEFAULT '',
      data          TEXT NOT NULL DEFAULT '{}',
      sort_order    INTEGER NOT NULL DEFAULT 0,
      status         INTEGER,
      status_text    TEXT,
      response_time  INTEGER,
      response_size  INTEGER,
      response_data  TEXT,
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    )
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_colreq_collection ON collection_requests(collection_id)`);

  // ── Environments table ──
  db.run(`
    CREATE TABLE IF NOT EXISTS environments (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      variables  TEXT NOT NULL DEFAULT '[]',
      is_active  INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);

  // ── Settings table ──
  db.run(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '{}'
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS ce_audit (
      audit_id         INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id  TEXT    NOT NULL,
      stage            TEXT    NOT NULL,
      model            TEXT,
      system_prompt    TEXT,
      user_prompt      TEXT,
      request_payload  TEXT,
      response_payload TEXT,
      headers          TEXT,
      meta             TEXT,
      duration_ms      INTEGER,
      error            TEXT,
      created_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_audit_conv  ON ce_audit(conversation_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_audit_stage ON ce_audit(stage)`);

  db.run(`
    CREATE TABLE IF NOT EXISTS ui_audit (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT    NOT NULL,
      module     TEXT    NOT NULL,
      button     TEXT,
      action     TEXT,
      metadata   TEXT,
      created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_ui_audit_event  ON ui_audit(event_type)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_ui_audit_module ON ui_audit(module)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_ui_audit_time   ON ui_audit(created_at DESC)`);

  db.run(`
    CREATE TABLE IF NOT EXISTS prompt_library (
      scenario      TEXT    PRIMARY KEY,
      system_prompt TEXT    NOT NULL,
      user_prompt   TEXT,
      agent_name    TEXT,
      updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS mock_request_log (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      mock_server_id  TEXT    NOT NULL,
      method          TEXT    NOT NULL,
      path            TEXT    NOT NULL,
      query_params    TEXT,
      headers         TEXT,
      body            TEXT,
      matched_endpoint_id TEXT,
      response_status INTEGER,
      response_time   INTEGER,
      created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_mock_log_server ON mock_request_log(mock_server_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_mock_log_time   ON mock_request_log(created_at DESC)`);

  db.run(`
    CREATE TABLE IF NOT EXISTS cookies (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      domain    TEXT    NOT NULL,
      path      TEXT    NOT NULL DEFAULT '/',
      name      TEXT    NOT NULL,
      value     TEXT    NOT NULL,
      expires   TEXT,
      http_only INTEGER NOT NULL DEFAULT 0,
      secure    INTEGER NOT NULL DEFAULT 0,
      same_site TEXT,
      created_at TEXT   NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(domain, path, name)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS script_console_log (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id  TEXT    NOT NULL,
      phase       TEXT    NOT NULL,
      level       TEXT    NOT NULL,
      message     TEXT    NOT NULL,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS ai_conversations (
      id           TEXT    PRIMARY KEY,
      title        TEXT    NOT NULL DEFAULT 'Untitled Conversation',
      provider     TEXT    NOT NULL DEFAULT '',
      model        TEXT    NOT NULL DEFAULT '',
      messages     TEXT    NOT NULL DEFAULT '[]',
      message_count INTEGER NOT NULL DEFAULT 0,
      token_total  INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);

  // daakia_ai_feature — one row per feature flag: key | enabled
  db.run(`
    CREATE TABLE IF NOT EXISTS daakia_ai_feature (
      key     TEXT    PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1
    )
  `);

  // trash_bin — soft-deleted items (history/collections/mock servers/environments only —
  // matches git-sync's scope), auto-purged 30 days after deletion.
  db.run(`
    CREATE TABLE IF NOT EXISTS trash_bin (
      id          TEXT PRIMARY KEY,
      category    TEXT NOT NULL,
      original_id TEXT NOT NULL,
      group_id    TEXT,
      label       TEXT NOT NULL,
      data        TEXT NOT NULL,
      deleted_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      expires_at  TEXT NOT NULL
    )
  `);
  /* Which workspace an entry was deleted from, so a restore puts it back
     there — not into whichever workspace happens to be open at the time. */
  if (!_columns(db, 'trash_bin').includes('workspace_id')) {
    db.run('ALTER TABLE trash_bin ADD COLUMN workspace_id TEXT');
  }
  db.run(`CREATE INDEX IF NOT EXISTS idx_trash_expires  ON trash_bin(expires_at)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_trash_category ON trash_bin(category)`);

  /*
    ── Themes ──

    The palettes somebody made or imported. The ones Daakia ships are code,
    not rows: they would be the same five in every database and would have to
    be migrated whenever one was adjusted.

    Two tables rather than one with a `kind` column, because they are two
    different vocabularies — thirteen seeds against nineteen ANSI slots — and
    the only thing a query ever wants is all of one kind.

    Not workspace-scoped, unlike environments and collections. A palette is
    about the person reading the screen rather than about the project, and a
    theme that changed when you switched workspace would read as a bug the
    first three times it happened.

    The palette is stored whole, as JSON, rather than a column per colour: a
    seed added in a later version would otherwise be a schema migration, and
    what reads it back validates every field anyway.
  */
  for (const table of ['daakia_themes', 'terminal_themes']) {
    db.run(`
      CREATE TABLE IF NOT EXISTS ${table} (
        id         TEXT PRIMARY KEY,
        label      TEXT NOT NULL,
        payload    TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      )
    `);
  }

  /*
    ── Scratchpads ──

    IntelliJ's scratch files: JSON, XML, YAML, SQL or text that somebody is
    holding on to while they work — a payload to compare, a query to run
    later. Not workspace-scoped, like the themes above: a scratch file is the
    person's notepad, and one that vanished when they switched workspace would
    be lost work. Folders nest the way collection folders do.
  */
  db.run(`
    CREATE TABLE IF NOT EXISTS scratchpad_folders (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      parent_id  TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS scratchpads (
      id         TEXT PRIMARY KEY,
      folder_id  TEXT NOT NULL,
      name       TEXT NOT NULL,
      type       TEXT NOT NULL DEFAULT 'json',
      content    TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_scratchpads_folder ON scratchpads(folder_id)`);
}

// ────────────────────── Migrations ──────────────────────

function _runMigrations(db: SqlJsDatabase): void {
  // Migration 1: Add parent_id to collections (for existing DBs without it)
  try {
    const info = db.exec("PRAGMA table_info(collections)");
    if (info.length > 0) {
      const cols = info[0].values.map(row => row[1]);
      if (!cols.includes('parent_id')) {
        db.run('ALTER TABLE collections ADD COLUMN parent_id TEXT REFERENCES collections(id) ON DELETE CASCADE');
        db.run('CREATE INDEX IF NOT EXISTS idx_collections_parent ON collections(parent_id)');
      }
      // Migration 2: Add protocol column to collections
      if (!cols.includes('protocol')) {
        db.run("ALTER TABLE collections ADD COLUMN protocol TEXT NOT NULL DEFAULT 'rest'");
        db.run('CREATE INDEX IF NOT EXISTS idx_collections_protocol ON collections(protocol)');
      }
    }
  } catch {
    // table doesn't exist yet — schema will handle it
  }

  // Migration 3: Add protocol column to request_history
  try {
    const info = db.exec("PRAGMA table_info(request_history)");
    if (info.length > 0) {
      const cols = info[0].values.map(row => row[1]);
      if (!cols.includes('protocol')) {
        db.run("ALTER TABLE request_history ADD COLUMN protocol TEXT NOT NULL DEFAULT 'rest'");
        db.run('CREATE INDEX IF NOT EXISTS idx_history_protocol ON request_history(protocol)');
      }
    }
  } catch {
    // table doesn't exist yet — schema will handle it
  }

  // Migration 5: Workspaces.
  //
  // Everything that exists predates the idea, so it all belongs to one. The
  // migration creates `My Workspace`, adds workspace_id to the three tables a
  // workspace owns, and stamps every existing row with it — nobody loses
  // anything and nobody is asked to choose a workspace before they can send a
  // request. Guarded by the column check rather than a version number, the way
  // the migrations above are.
  try {
    _migrateWorkspaces(db);
  } catch (err) {
    console.error('[daakia] workspace migration failed:', err);
  }

  // Migration 4: Add response columns to collection_requests (History already captured
  // a response for every request; saving to a Collection silently dropped it).
  try {
    const info = db.exec("PRAGMA table_info(collection_requests)");
    if (info.length > 0) {
      const cols = info[0].values.map(row => row[1]);
      if (!cols.includes('response_data')) {
        db.run('ALTER TABLE collection_requests ADD COLUMN status INTEGER');
        db.run('ALTER TABLE collection_requests ADD COLUMN status_text TEXT');
        db.run('ALTER TABLE collection_requests ADD COLUMN response_time INTEGER');
        db.run('ALTER TABLE collection_requests ADD COLUMN response_size INTEGER');
        db.run('ALTER TABLE collection_requests ADD COLUMN response_data TEXT');
      }
    }
  } catch {
    // table doesn't exist yet — schema will handle it
  }
  // Migration 6: relabel requests a non-REST collection saved as an HTTP verb.
  try {
    _relabelNonRestRequests(db);
  } catch (err) {
    console.error('[daakia] request-label migration failed:', err);
  }

  // Migration 7: the history cap's old default, stored as though chosen.
  try {
    _raiseLegacyHistoryCap(db);
  } catch (err) {
    console.error('[daakia] history-cap migration failed:', err);
  }
}

/**
 * Raise a stored history cap of exactly 500 to 2,000 — once.
 *
 * ── Why this is needed at all ──
 *
 * The default went from 500 to 2,000 when History became searchable. But the
 * Settings panel saves the whole `general` object whenever anything in it
 * changes, defaults included, so almost everybody who has ever touched a
 * setting has `maxHistoryEntries: 500` stored — and a stored value wins over
 * the default. The raise reached nobody who had used Settings.
 *
 * ── Why exactly 500, and why only once ──
 *
 * 500 is the value the old default wrote; anything else is somebody's own
 * number and is left alone. The marker lives under its own key rather than
 * inside `general`, because the panel rewrites `general` wholesale and would
 * drop an unknown field — and then a 500 somebody chose deliberately, after
 * this ran, would be raised again on the next start.
 */
function _raiseLegacyHistoryCap(db: SqlJsDatabase): void {
  const MARKER = 'migration.historyCap2000';
  const done = db.exec('SELECT value FROM app_settings WHERE key = ?', [MARKER]);
  if (done.length && done[0].values.length) return;

  const rows = db.exec('SELECT value FROM app_settings WHERE key = ?', ['general']);
  const raw = rows.length && rows[0].values.length ? rows[0].values[0][0] : undefined;
  if (typeof raw === 'string') {
    const general = JSON.parse(raw) as Record<string, unknown>;
    if (general.maxHistoryEntries === 500) {
      general.maxHistoryEntries = 2000;
      db.run('UPDATE app_settings SET value = ? WHERE key = ?', [JSON.stringify(general), 'general']);
    }
  }
  db.run('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [MARKER, '"done"']);
}

/**
 * The label a protocol’s requests carry, mirroring `getDisplayMethod` in the
 * webview. Duplicated rather than imported because the host cannot reach into
 * webview code, and a migration that silently disagreed with the writer would
 * be worse than one that repeats six strings.
 */
const PROTOCOL_LABEL: Record<string, string> = {
  graphql: 'GQL', grpc: 'GRPC', soap: 'SOAP', ai: 'AI', mcp: 'MCP',
};

/** The four realtime transports, as `getDisplayMethod` spells them. */
const RT_LABEL: Record<string, string> = {
  sse: 'SSE', socketio: 'SIO', mqtt: 'MQTT', websocket: 'WS',
};

const HTTP_VERBS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/**
 * Relabel requests that a non-REST collection saved as an HTTP verb.
 *
 * See the note on Migration 6. Idempotent: a second run finds no row whose
 * method is still a verb, so it writes nothing.
 */
function _relabelNonRestRequests(db: SqlJsDatabase): void {
  const info = db.exec('PRAGMA table_info(collections)');
  if (info.length === 0) return;
  const cols = info[0].values.map(row => row[1]);
  if (!cols.includes('protocol')) return;

  /* The root of each collection decides the protocol: a subfolder made before
     the protocol column existed says 'rest' while its tree is GraphQL. */
  const rows = db.exec(`
    WITH RECURSIVE root(id, root_id) AS (
      SELECT id, id FROM collections WHERE parent_id IS NULL
      UNION ALL
      SELECT c.id, r.root_id FROM collections c JOIN root r ON c.parent_id = r.id
    )
    SELECT req.id, req.method, req.data, c.protocol
      FROM collection_requests req
      JOIN root  ON root.id = req.collection_id
      JOIN collections c ON c.id = root.root_id
     WHERE c.protocol IS NOT NULL AND c.protocol <> 'rest'
  `);
  if (rows.length === 0) return;

  let changed = 0;
  for (const row of rows[0].values) {
    const id = String(row[0]);
    const method = String(row[1] ?? '').toUpperCase();
    if (!HTTP_VERBS.has(method)) continue;

    const protocol = String(row[3]);
    let label = PROTOCOL_LABEL[protocol];
    if (!label) {
      if (protocol !== 'websocket') continue;
      /* The transport is in the request’s own blob, not in a column. */
      let transport = 'websocket';
      try {
        const data = JSON.parse(String(row[2] ?? '{}'));
        const rt = data?.authData?.rt_protocol ?? data?.rt_protocol;
        if (typeof rt === 'string' && rt in RT_LABEL) transport = rt;
      } catch {
        // a blob we cannot read is a websocket request with nothing recorded
      }
      label = RT_LABEL[transport];
    }

    db.run('UPDATE collection_requests SET method = ? WHERE id = ?', [label, id]);
    changed++;
  }

  if (changed > 0) {
    console.log(`[daakia] relabelled ${changed} request(s) saved with an HTTP verb by a non-REST collection`);
    scheduleSave();
  }
}

/** Testing seam: run the relabel migration against a handle the test owns. */
/** The history-cap migration, exposed for its test. */
export function _raiseLegacyHistoryCapForTest(db: SqlJsDatabase): void {
  _raiseLegacyHistoryCap(db);
}

export function _relabelNonRestRequestsForTest(db: SqlJsDatabase): void {
  _relabelNonRestRequests(db);
}
/** The workspace every pre-workspace row is stamped with. */
export const DEFAULT_WORKSPACE_ID = 'ws-default';

/**
 * The workspace the scoped queries below read and write against.
 *
 * Imported lazily rather than at module load: workspaces.ts imports getDb from
 * here, and a static import both ways is a cycle that leaves one of the two
 * half-initialised depending on which is loaded first.
 */
function activeWorkspaceId(): string {
  if (_activeWorkspaceResolver) return _activeWorkspaceResolver();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return (require('./workspaces') as typeof import('./workspaces')).getActiveWorkspaceId();
}

/* workspaces.ts hands itself over when it loads. The require above is then
   never reached — which matters under vitest, whose module loader serves
   `import` but not a runtime `require` of a .ts file. */
let _activeWorkspaceResolver: (() => string) | undefined;
export function _registerActiveWorkspaceResolver(fn: () => string): void {
  _activeWorkspaceResolver = fn;
}

/**
 * The box above collections.
 *
 * A workspace owns what you are testing — collections, environments, and the
 * history of requests sent from them. It deliberately does not own what you
 * test *with*: mock servers bind real ports on this machine, dk8s points at
 * real infrastructure, and provider keys are yours rather than the project's.
 * Those stay common.
 *
 * Created here rather than only in _createSchema because an existing database
 * runs its migrations *before* the schema statements, so the workspace
 * migration would otherwise be inserting into a table that does not exist yet
 * — and would silently do nothing for one whole session.
 */
function _createWorkspacesTable(db: SqlJsDatabase): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      path         TEXT,
      color        TEXT,
      docs         TEXT,
      sort_order   INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      last_used_at TEXT
    )
  `);
}

/**
 * Who a workspace belongs to, and whether its owner shares it.
 *
 * `owner_id` is null for your own workspaces. A teammate's shared workspace,
 * brought in by Git Sync, carries their sync id and name here and is read-only:
 * it is a copy of something they own, rebuilt from their folder on every sync,
 * so an edit made to it would be thrown away the next time anyway.
 *
 * `shared` only means anything on your own: it is the switch that makes Git
 * Sync publish the workspace to teammates.
 */
function _addWorkspaceOwnership(db: SqlJsDatabase): void {
  const cols = _columns(db, 'workspaces');
  if (!cols.includes('shared')) db.run('ALTER TABLE workspaces ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('owner_id')) db.run('ALTER TABLE workspaces ADD COLUMN owner_id TEXT');
  if (!cols.includes('owner_name')) db.run('ALTER TABLE workspaces ADD COLUMN owner_name TEXT');
}

/** Columns on a table, or [] when the table is not there yet. */
function _columns(db: SqlJsDatabase, table: string): string[] {
  try {
    const info = db.exec(`PRAGMA table_info(${table})`);
    return info.length > 0 ? info[0].values.map(row => String(row[1])) : [];
  } catch {
    return [];
  }
}

/** The three tables a workspace owns — and only those three. */
const WORKSPACE_SCOPED = ['collections', 'environments', 'request_history'] as const;

/** Testing seam: run the workspace migration against a handle the test owns. */
export function _migrateWorkspacesForTest(db: SqlJsDatabase): void {
  _migrateWorkspaces(db);
}

function _migrateWorkspaces(db: SqlJsDatabase): void {
  _createWorkspacesTable(db);
  _addWorkspaceOwnership(db);

  // Someone has to own the rows that already exist.
  const existing = db.exec('SELECT COUNT(*) FROM workspaces');
  const count = existing.length > 0 ? Number(existing[0].values[0][0]) : 0;
  if (count === 0) {
    db.run(
      `INSERT INTO workspaces (id, name, sort_order, last_used_at)
       VALUES (?, ?, 0, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      [DEFAULT_WORKSPACE_ID, 'My Workspace'],
    );
  }

  for (const table of WORKSPACE_SCOPED) {
    const cols = _columns(db, table);
    if (cols.length === 0) continue;

    if (!cols.includes('workspace_id')) {
      /* No NOT NULL: SQLite cannot add a NOT NULL column without a constant
         default, and a default here would silently re-home rows written by a
         later bug. The stamp below fills them instead. */
      db.run(`ALTER TABLE ${table} ADD COLUMN workspace_id TEXT`);
      db.run(`CREATE INDEX IF NOT EXISTS idx_${table}_workspace ON ${table}(workspace_id)`);
    }

    /* Unconditional, not only when the column is new. A row with no workspace
       belongs to nobody, so every scoped query filters it out and it is gone
       from the app while still sitting in the file — which is indistinguishable
       from data loss. It can happen from a crash between the ALTER and the
       stamp, or from any import path that forgets the id. Adopting it into the
       default workspace on every open is the repair. */
    db.run(`UPDATE ${table} SET workspace_id = ? WHERE workspace_id IS NULL`,
           [DEFAULT_WORKSPACE_ID]);
  }
}

// ────────────────────── Generic KV CRUD ──────────────────────

export function upsert<T>(collection: string, id: string, record: T): T {
  if (!_db) { return record; }
  _db.run(
    'INSERT OR REPLACE INTO kv (collection, id, data) VALUES (?, ?, ?)',
    [collection, id, JSON.stringify(record)]
  );
  _scheduleSave();
  return record;
}

export function remove(collection: string, id: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM kv WHERE collection = ? AND id = ?', [collection, id]);
  _scheduleSave();
}

export function findAll<T>(collection: string): T[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT data FROM kv WHERE collection = ?');
  stmt.bind([collection]);
  const results: T[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as { data: string };
    results.push(JSON.parse(row.data) as T);
  }
  stmt.free();
  return results;
}

export function findById<T>(collection: string, id: string): T | undefined {
  if (!_db) { return undefined; }
  const stmt = _db.prepare('SELECT data FROM kv WHERE collection = ? AND id = ?');
  stmt.bind([collection, id]);
  let result: T | undefined;
  if (stmt.step()) {
    const row = stmt.getAsObject() as { data: string };
    result = JSON.parse(row.data) as T;
  }
  stmt.free();
  return result;
}

export function readCollection<T>(collection: string): Record<string, T> {
  if (!_db) { return {}; }
  const stmt = _db.prepare('SELECT id, data FROM kv WHERE collection = ?');
  stmt.bind([collection]);
  const result: Record<string, T> = {};
  while (stmt.step()) {
    const row = stmt.getAsObject() as { id: string; data: string };
    result[row.id] = JSON.parse(row.data) as T;
  }
  stmt.free();
  return result;
}

export function writeCollection<T>(collection: string, data: Record<string, T>): void {
  if (!_db) { return; }
  _db.run('DELETE FROM kv WHERE collection = ?', [collection]);
  for (const [id, record] of Object.entries(data)) {
    _db.run(
      'INSERT INTO kv (collection, id, data) VALUES (?, ?, ?)',
      [collection, id, JSON.stringify(record)]
    );
  }
  _scheduleSave();
}

// ────────────────────── History ──────────────────────

export interface HistoryRow {
  id?: number;
  request_id?: string;
  method: string;
  url: string;
  status?: number;
  status_text?: string;
  response_time?: number;
  response_size?: number;
  request_data?: string;
  response_data?: string;
  protocol?: string;
  created_at?: string;
}

export function insertHistory(entry: HistoryRow): void {
  if (!_db) { return; }
  _db.run(`
    INSERT INTO request_history (request_id, method, url, status, status_text, response_time, response_size, request_data, response_data, protocol, workspace_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    entry.request_id ?? null,
    entry.method,
    entry.url,
    entry.status ?? null,
    entry.status_text ?? null,
    entry.response_time ?? null,
    entry.response_size ?? null,
    entry.request_data ?? null,
    entry.response_data ?? null,
    entry.protocol ?? 'rest',
    activeWorkspaceId(),
  ]);
  _scheduleSave();
}

/** Insert a history row only if no row with the same request_id + created_at already exists —
 * used by git-sync import so re-syncing the same history.daakia.json never duplicates entries.
 * created_at is required for the dedup check; rows without it (shouldn't happen — the column
 * defaults on insert) are skipped rather than risk duplicate-free import silently importing dupes. */
export function insertHistoryIfNew(entry: HistoryRow): boolean {
  if (!_db || !entry.created_at) return false;
  const stmt = _db.prepare(
    'SELECT id FROM request_history WHERE workspace_id = ? AND request_id IS ? AND created_at = ? LIMIT 1');
  stmt.bind([activeWorkspaceId(), entry.request_id ?? null, entry.created_at]);
  const exists = stmt.step();
  stmt.free();
  if (exists) return false;

  _db.run(`
    INSERT INTO request_history (request_id, method, url, status, status_text, response_time, response_size, request_data, response_data, protocol, created_at, workspace_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    entry.request_id ?? null,
    entry.method,
    entry.url,
    entry.status ?? null,
    entry.status_text ?? null,
    entry.response_time ?? null,
    entry.response_size ?? null,
    entry.request_data ?? null,
    entry.response_data ?? null,
    entry.protocol ?? 'rest',
    entry.created_at,
    activeWorkspaceId(),
  ]);
  _scheduleSave();
  return true;
}

export function getHistory(limit = 100, offset = 0, protocol?: string): HistoryRow[] {
  if (!_db) { return []; }
  const sql = protocol
    ? 'SELECT * FROM request_history WHERE workspace_id = ? AND protocol = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
    : 'SELECT * FROM request_history WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?';
  const stmt = _db.prepare(sql);
  stmt.bind(protocol
    ? [activeWorkspaceId(), protocol, limit, offset]
    : [activeWorkspaceId(), limit, offset]);
  const results: HistoryRow[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as HistoryRow);
  }
  stmt.free();
  return results;
}

export function getHistoryById(id: number): HistoryRow | undefined {
  if (!_db) { return undefined; }
  const stmt = _db.prepare('SELECT * FROM request_history WHERE id = ?');
  stmt.bind([id]);
  let result: HistoryRow | undefined;
  if (stmt.step()) { result = stmt.getAsObject() as unknown as HistoryRow; }
  stmt.free();
  return result;
}

export function clearHistory(protocol?: string): void {
  if (!_db) { return; }
  if (protocol) {
    _db.run('DELETE FROM request_history WHERE workspace_id = ? AND protocol = ?', [activeWorkspaceId(), protocol]);
  } else {
    _db.run('DELETE FROM request_history WHERE workspace_id = ?', [activeWorkspaceId()]);
  }
  _scheduleSave();
}

export function deleteHistoryById(id: number): void {
  if (!_db) { return; }
  _db.run('DELETE FROM request_history WHERE id = ?', [id]);
  _scheduleSave();
}

export function trimHistory(maxEntries: number): void {
  if (!_db || maxEntries <= 0) { return; }
  _db.run(
    `DELETE FROM request_history WHERE workspace_id = ? AND id NOT IN (
      SELECT id FROM request_history WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?
    )`,
    [activeWorkspaceId(), activeWorkspaceId(), maxEntries]
  );
  _scheduleSave();
}

// ────────────────────── Audit ──────────────────────

export interface CeAuditEntry {
  audit_id?: number;
  conversation_id: string;
  stage: string;
  model?: string;
  system_prompt?: string;
  user_prompt?: string;
  request_payload?: string;
  response_payload?: string;
  headers?: string;
  meta?: string;
  duration_ms?: number;
  error?: string;
  created_at?: string;
}

export function insertAudit(entry: CeAuditEntry): void {
  if (!_db) { return; }
  _db.run(`
    INSERT INTO ce_audit (conversation_id, stage, model, system_prompt, user_prompt, request_payload, response_payload, headers, meta, duration_ms, error)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    entry.conversation_id,
    entry.stage,
    entry.model ?? null,
    entry.system_prompt ?? null,
    entry.user_prompt ?? null,
    entry.request_payload ?? null,
    entry.response_payload ?? null,
    entry.headers ?? null,
    entry.meta ?? null,
    entry.duration_ms ?? null,
    entry.error ?? null,
  ]);
  _scheduleSave();
}

export function getAuditEntries(limit = 50): CeAuditEntry[] {
  if (!_db) { return []; }
  const stmt = _db.prepare(
    'SELECT * FROM ce_audit ORDER BY created_at DESC LIMIT ?'
  );
  stmt.bind([limit]);
  const results: CeAuditEntry[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as CeAuditEntry);
  }
  stmt.free();
  return results;
}

export function deleteAuditEntry(auditId: number): void {
  if (!_db) { return; }
  _db.run('DELETE FROM ce_audit WHERE audit_id = ?', [auditId]);
  _scheduleSave();
}

export function deleteAuditEntries(auditIds: number[]): void {
  if (!_db || !auditIds.length) { return; }
  const placeholders = auditIds.map(() => '?').join(',');
  _db.run(`DELETE FROM ce_audit WHERE audit_id IN (${placeholders})`, auditIds);
  _scheduleSave();
}

export function clearAuditEntries(): void {
  if (!_db) { return; }
  _db.run('DELETE FROM ce_audit');
  _scheduleSave();
}

// ────────────────────── UI Audit ──────────────────────

export interface UiAuditEntry {
  id: number;
  event_type: string;
  module: string;
  button?: string;
  action?: string;
  metadata?: string;
  created_at: string;
}

export function insertUiAudit(entry: Omit<UiAuditEntry, 'id' | 'created_at'>): void {
  if (!_db) { return; }
  _db.run(
    'INSERT INTO ui_audit (event_type, module, button, action, metadata) VALUES (?, ?, ?, ?, ?)',
    [entry.event_type, entry.module, entry.button ?? null, entry.action ?? null, entry.metadata ?? null]
  );
  _scheduleSave();
}

export function getUiAuditEntries(limit = 200): UiAuditEntry[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT * FROM ui_audit ORDER BY created_at DESC LIMIT ?');
  stmt.bind([limit]);
  const results: UiAuditEntry[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as UiAuditEntry);
  }
  stmt.free();
  return results;
}

export function clearUiAuditEntries(): void {
  if (!_db) { return; }
  _db.run('DELETE FROM ui_audit');
  _scheduleSave();
}

// ────────────────────── Prompt Library ──────────────────────

export interface PromptRow {
  scenario: string;
  system_prompt: string;
  user_prompt?: string;
  agent_name?: string;
  updated_at?: string;
}

export function getCustomPrompt(scenario: string): PromptRow | undefined {
  if (!_db) { return undefined; }
  const stmt = _db.prepare('SELECT * FROM prompt_library WHERE scenario = ?');
  stmt.bind([scenario]);
  let result: PromptRow | undefined;
  if (stmt.step()) {
    result = stmt.getAsObject() as unknown as PromptRow;
  }
  stmt.free();
  return result;
}

export function upsertPrompt(scenario: string, prompt: PromptRow): void {
  if (!_db) { return; }
  _db.run(`
    INSERT OR REPLACE INTO prompt_library (scenario, system_prompt, user_prompt, agent_name, updated_at)
    VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  `, [scenario, prompt.system_prompt, prompt.user_prompt ?? null, prompt.agent_name ?? null]);
  _scheduleSave();
}

export function resetPrompt(scenario: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM prompt_library WHERE scenario = ?', [scenario]);
  _scheduleSave();
}

export function getAllPrompts(): PromptRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT * FROM prompt_library ORDER BY updated_at DESC');
  const results: PromptRow[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as PromptRow);
  }
  stmt.free();
  return results;
}

// ────────────────────── Collections (dedicated table) ──────────────────────

export interface CollectionRow {
  id: string;
  name: string;
  parent_id: string | null;
  data?: string;
  sort_order?: number;
}

export interface CollectionRequestRow {
  id: string;
  collection_id: string;
  name: string;
  method: string;
  url: string;
  data?: string;
  sort_order?: number;
  // Last captured response — mirrors request_history's response columns, populated
  // when the request is saved from a tab/history item that already has a response.
  status?: number;
  status_text?: string;
  response_time?: number;
  response_size?: number;
  response_data?: string;
}

export interface CollectionTreeNode {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  children: CollectionTreeNode[];
  requests: CollectionRequestRow[];
}

/** Get flat list of all collections */
export function getAllCollections(): CollectionRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT id, name, parent_id, sort_order FROM collections WHERE workspace_id = ? ORDER BY sort_order, name');
  stmt.bind([activeWorkspaceId()]);
  const results: CollectionRow[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as CollectionRow);
  }
  stmt.free();
  return results;
}

/** Get full nested tree of collections with their requests */
export function getCollectionTree(protocol?: string): CollectionTreeNode[] {
  if (!_db) { return []; }

  // Get collections filtered by protocol
  const colSql = protocol
    ? 'SELECT id, name, parent_id, sort_order FROM collections WHERE workspace_id = ? AND protocol = ? ORDER BY sort_order, name'
    : 'SELECT id, name, parent_id, sort_order FROM collections WHERE workspace_id = ? ORDER BY sort_order, name';
  const colStmt = _db.prepare(colSql);
  colStmt.bind(protocol ? [activeWorkspaceId(), protocol] : [activeWorkspaceId()]);
  const flatList: CollectionTreeNode[] = [];
  while (colStmt.step()) {
    const row = colStmt.getAsObject() as { id: string; name: string; parent_id: string | null; sort_order: number };
    flatList.push({ ...row, children: [], requests: [] });
  }
  colStmt.free();

  // Get all requests
  const reqStmt = _db.prepare('SELECT id, collection_id, name, method, url, data, sort_order, status, status_text, response_time, response_size, response_data FROM collection_requests ORDER BY sort_order');
  while (reqStmt.step()) {
    const req = reqStmt.getAsObject() as unknown as CollectionRequestRow;
    const parent = flatList.find(c => c.id === req.collection_id);
    if (parent) { parent.requests.push(req); }
  }
  reqStmt.free();

  // Build tree
  const map = new Map<string, CollectionTreeNode>();
  for (const node of flatList) { map.set(node.id, node); }

  const roots: CollectionTreeNode[] = [];
  for (const node of flatList) {
    if (node.parent_id && map.has(node.parent_id)) {
      map.get(node.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

/** Get direct children of a folder (or root if parentId is null) */
export function getCollectionChildren(parentId: string | null): { folders: CollectionRow[]; requests: CollectionRequestRow[] } {
  if (!_db) { return { folders: [], requests: [] }; }

  const folders: CollectionRow[] = [];
  const folderStmt = parentId
    ? _db.prepare('SELECT id, name, parent_id, sort_order FROM collections WHERE workspace_id = ? AND parent_id = ? ORDER BY sort_order, name')
    : _db.prepare('SELECT id, name, parent_id, sort_order FROM collections WHERE workspace_id = ? AND parent_id IS NULL ORDER BY sort_order, name');
  folderStmt.bind(parentId ? [activeWorkspaceId(), parentId] : [activeWorkspaceId()]);
  while (folderStmt.step()) {
    folders.push(folderStmt.getAsObject() as unknown as CollectionRow);
  }
  folderStmt.free();

  const requests: CollectionRequestRow[] = [];
  if (parentId) {
    const reqStmt = _db.prepare('SELECT id, collection_id, name, method, url, data, sort_order, status, status_text, response_time, response_size, response_data FROM collection_requests WHERE collection_id = ? ORDER BY sort_order');
    reqStmt.bind([parentId]);
    while (reqStmt.step()) {
      requests.push(reqStmt.getAsObject() as unknown as CollectionRequestRow);
    }
    reqStmt.free();
  }

  return { folders, requests };
}

/** Get breadcrumb path from root to a given collection */
export function getCollectionBreadcrumb(id: string): { id: string; name: string }[] {
  if (!_db) { return []; }
  const path: { id: string; name: string }[] = [];
  let currentId: string | null = id;

  while (currentId) {
    const stmt = _db.prepare('SELECT id, name, parent_id FROM collections WHERE id = ?');
    stmt.bind([currentId]);
    if (stmt.step()) {
      const row = stmt.getAsObject() as { id: string; name: string; parent_id: string | null };
      path.unshift({ id: row.id, name: row.name });
      currentId = row.parent_id;
    } else {
      currentId = null;
    }
    stmt.free();
  }
  return path;
}

/** Create or update a collection/folder */
export function upsertCollection(id: string, name: string, parentId?: string | null, protocol?: string): void {
  if (!_db) { return; }
  if (protocol) {
    _db.run(
      `INSERT INTO collections (id, name, parent_id, protocol, workspace_id, updated_at) VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id, protocol = excluded.protocol, updated_at = excluded.updated_at`,
      [id, name, parentId ?? null, protocol, activeWorkspaceId()]
    );
  } else {
    _db.run(
      `INSERT INTO collections (id, name, parent_id, workspace_id, updated_at) VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id, updated_at = excluded.updated_at`,
      [id, name, parentId ?? null, activeWorkspaceId()]
    );
  }
  _scheduleSave();
}

/** Move a collection to a new parent */
export function moveCollection(id: string, newParentId: string | null): void {
  if (!_db) { return; }
  _db.run(
    `UPDATE collections SET parent_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    [newParentId, id]
  );
  _scheduleSave();
}

/** Reorder collections within a parent (set sort_order for each id in order) */
export function reorderCollections(ids: string[]): void {
  if (!_db) { return; }
  for (let i = 0; i < ids.length; i++) {
    _db.run('UPDATE collections SET sort_order = ? WHERE id = ?', [i, ids[i]]);
  }
  _scheduleSave();
}

/** Move a request to a different collection */
export function moveRequest(requestId: string, newCollectionId: string): void {
  if (!_db) { return; }
  _db.run('UPDATE collection_requests SET collection_id = ? WHERE id = ?', [newCollectionId, requestId]);
  _scheduleSave();
}

/** Reorder requests within a collection */
export function reorderRequests(ids: string[]): void {
  if (!_db) { return; }
  for (let i = 0; i < ids.length; i++) {
    _db.run('UPDATE collection_requests SET sort_order = ? WHERE id = ?', [i, ids[i]]);
  }
  _scheduleSave();
}

/** Get collection data (properties JSON) */
export function getCollectionData(id: string): string {
  if (!_db) { return '{}'; }
  const stmt = _db.prepare('SELECT data FROM collections WHERE id = ?');
  stmt.bind([id]);
  let result = '{}';
  if (stmt.step()) {
    const row = stmt.getAsObject() as { data: string };
    result = row.data || '{}';
  }
  stmt.free();
  return result;
}

/** Update collection data (properties JSON) */
export function updateCollectionData(id: string, data: string): void {
  if (!_db) { return; }
  _db.run(
    `UPDATE collections SET data = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    [data, id]
  );
  _scheduleSave();
}

/** Duplicate a collection (with children and requests) */
export function duplicateCollection(id: string): string | null {
  if (!_db) { return null; }

  // Get source collection
  const stmt = _db.prepare('SELECT id, name, parent_id, data, sort_order FROM collections WHERE id = ?');
  stmt.bind([id]);
  if (!stmt.step()) { stmt.free(); return null; }
  const source = stmt.getAsObject() as { id: string; name: string; parent_id: string | null; data: string; sort_order: number };
  stmt.free();

  // Create new collection with " Copy" suffix
  const newId = crypto.randomUUID();
  _db.run(
    `INSERT INTO collections (id, name, parent_id, data, sort_order, workspace_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
    [newId, `${source.name} Copy`, source.parent_id, source.data, source.sort_order + 1, activeWorkspaceId()]
  );

  // Copy all requests
  const reqStmt = _db.prepare('SELECT id, name, method, url, data, sort_order FROM collection_requests WHERE collection_id = ? ORDER BY sort_order');
  reqStmt.bind([id]);
  while (reqStmt.step()) {
    const req = reqStmt.getAsObject() as { id: string; name: string; method: string; url: string; data: string; sort_order: number };
    const newReqId = crypto.randomUUID();
    _db!.run(
      `INSERT INTO collection_requests (id, collection_id, name, method, url, data, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      [newReqId, newId, req.name, req.method, req.url, req.data, req.sort_order]
    );
  }
  reqStmt.free();

  // Recursively duplicate child collections
  const childStmt = _db.prepare('SELECT id FROM collections WHERE parent_id = ?');
  childStmt.bind([id]);
  const childIds: string[] = [];
  while (childStmt.step()) {
    childIds.push((childStmt.getAsObject() as { id: string }).id);
  }
  childStmt.free();

  for (const childId of childIds) {
    _duplicateCollectionRecursive(childId, newId);
  }

  _scheduleSave();
  return newId;
}

function _duplicateCollectionRecursive(sourceId: string, newParentId: string): void {
  if (!_db) { return; }
  const stmt = _db.prepare('SELECT id, name, data, sort_order FROM collections WHERE id = ?');
  stmt.bind([sourceId]);
  if (!stmt.step()) { stmt.free(); return; }
  const source = stmt.getAsObject() as { id: string; name: string; data: string; sort_order: number };
  stmt.free();

  const newId = crypto.randomUUID();
  _db.run(
    `INSERT INTO collections (id, name, parent_id, data, sort_order, workspace_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
    [newId, source.name, newParentId, source.data, source.sort_order, activeWorkspaceId()]
  );

  // Copy requests
  const reqStmt = _db.prepare('SELECT name, method, url, data, sort_order FROM collection_requests WHERE collection_id = ? ORDER BY sort_order');
  reqStmt.bind([sourceId]);
  while (reqStmt.step()) {
    const req = reqStmt.getAsObject() as { name: string; method: string; url: string; data: string; sort_order: number };
    _db!.run(
      `INSERT INTO collection_requests (id, collection_id, name, method, url, data, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      [crypto.randomUUID(), newId, req.name, req.method, req.url, req.data, req.sort_order]
    );
  }
  reqStmt.free();

  // Recurse into children
  const childStmt = _db.prepare('SELECT id FROM collections WHERE parent_id = ?');
  childStmt.bind([sourceId]);
  const childIds: string[] = [];
  while (childStmt.step()) {
    childIds.push((childStmt.getAsObject() as { id: string }).id);
  }
  childStmt.free();

  for (const childId of childIds) {
    _duplicateCollectionRecursive(childId, newId);
  }
}

/** Duplicate a single request */
export function duplicateCollectionRequest(requestId: string): string | null {
  if (!_db) { return null; }
  const stmt = _db.prepare('SELECT collection_id, name, method, url, data, sort_order FROM collection_requests WHERE id = ?');
  stmt.bind([requestId]);
  if (!stmt.step()) { stmt.free(); return null; }
  const req = stmt.getAsObject() as { collection_id: string; name: string; method: string; url: string; data: string; sort_order: number };
  stmt.free();

  const newId = crypto.randomUUID();
  _db.run(
    `INSERT INTO collection_requests (id, collection_id, name, method, url, data, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
    [newId, req.collection_id, `${req.name} Copy`, req.method, req.url, req.data, req.sort_order + 1]
  );
  _scheduleSave();
  return newId;
}

/** Get one collection node plus its full descendant tree (children + requests), including
 * `protocol` per node — used to snapshot a collection into the trash bin before deleting it. */
export function getCollectionSubtree(id: string): (CollectionTreeNode & { protocol?: string }) | undefined {
  if (!_db) { return undefined; }
  const colStmt = _db.prepare('SELECT id, name, parent_id, sort_order, protocol FROM collections WHERE workspace_id = ?');
  colStmt.bind([activeWorkspaceId()]);
  const flatMap = new Map<string, CollectionTreeNode & { protocol?: string }>();
  while (colStmt.step()) {
    const row = colStmt.getAsObject() as { id: string; name: string; parent_id: string | null; sort_order: number; protocol?: string };
    flatMap.set(row.id, { ...row, children: [], requests: [] });
  }
  colStmt.free();

  const reqStmt = _db.prepare('SELECT id, collection_id, name, method, url, data, sort_order, status, status_text, response_time, response_size, response_data FROM collection_requests ORDER BY sort_order');
  while (reqStmt.step()) {
    const req = reqStmt.getAsObject() as unknown as CollectionRequestRow;
    flatMap.get(req.collection_id)?.requests.push(req);
  }
  reqStmt.free();

  for (const node of flatMap.values()) {
    if (node.parent_id && flatMap.has(node.parent_id)) {
      flatMap.get(node.parent_id)!.children.push(node);
    }
  }
  return flatMap.get(id);
}

/** Get every root collection across all protocols, each node tagged with its own
 * `protocol` — used for a full lossless Daakia JSON export ("Export as JSON" with
 * no specific collection selected). Mirrors {@link getCollectionSubtree}. */
export function getAllCollectionTrees(): (CollectionTreeNode & { protocol?: string })[] {
  if (!_db) { return []; }
  const colStmt = _db.prepare('SELECT id, name, parent_id, sort_order, protocol FROM collections WHERE workspace_id = ? ORDER BY sort_order, name');
  colStmt.bind([activeWorkspaceId()]);
  const flatMap = new Map<string, CollectionTreeNode & { protocol?: string }>();
  while (colStmt.step()) {
    const row = colStmt.getAsObject() as { id: string; name: string; parent_id: string | null; sort_order: number; protocol?: string };
    flatMap.set(row.id, { ...row, children: [], requests: [] });
  }
  colStmt.free();

  const reqStmt = _db.prepare('SELECT id, collection_id, name, method, url, data, sort_order, status, status_text, response_time, response_size, response_data FROM collection_requests ORDER BY sort_order');
  while (reqStmt.step()) {
    const req = reqStmt.getAsObject() as unknown as CollectionRequestRow;
    flatMap.get(req.collection_id)?.requests.push(req);
  }
  reqStmt.free();

  const roots: (CollectionTreeNode & { protocol?: string })[] = [];
  for (const node of flatMap.values()) {
    if (node.parent_id && flatMap.has(node.parent_id)) {
      flatMap.get(node.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

/** Delete a collection and all its children (cascade) + requests */
export function deleteCollection(id: string): void {
  if (!_db) { return; }
  // Recursively collect all descendant collection IDs
  const idsToDelete: string[] = [];
  const collectIds = (parentId: string) => {
    idsToDelete.push(parentId);
    const stmt = _db!.prepare('SELECT id FROM collections WHERE parent_id = ?');
    stmt.bind([parentId]);
    while (stmt.step()) {
      const child = stmt.getAsObject() as { id: string };
      collectIds(child.id);
    }
    stmt.free();
  };
  collectIds(id);

  // Delete requests for all collected IDs
  for (const cid of idsToDelete) {
    _db.run('DELETE FROM collection_requests WHERE collection_id = ?', [cid]);
  }
  // Delete collections (children first due to FK, but we'll just delete all)
  for (const cid of [...idsToDelete].reverse()) {
    _db.run('DELETE FROM collections WHERE id = ?', [cid]);
  }
  _scheduleSave();
}

export function upsertCollectionRequest(req: CollectionRequestRow): void {
  if (!_db) { return; }
  // Response fields are optional — a plain request-definition save (e.g. importers,
  // rename, reorder) must not blow away a previously-captured response, so on conflict
  // an omitted value falls back to whatever is already stored via COALESCE.
  // sort_order is included ONLY when the caller supplies one.
    //
    // The column is `INTEGER NOT NULL DEFAULT 0`, and a DEFAULT applies only when the column
    // is OMITTED — binding an explicit NULL violates the NOT NULL constraint and throws. An
    // earlier version listed the column unconditionally with `?? null`, which made EVERY
    // save-to-collection fail (the normal Save button included, not just importers): the
    // request never landed and the user saw an empty collection with no error surfaced.
    // Omitting it also preserves an existing row's position on a plain re-save, which is
    // what a rename or a response update should do.
    const withOrder = req.sort_order !== undefined && req.sort_order !== null;
    _db.run(
      withOrder
        ? `INSERT INTO collection_requests (id, collection_id, name, method, url, data, sort_order, status, status_text, response_time, response_size, response_data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name, method = excluded.method, url = excluded.url, data = excluded.data,
             sort_order = excluded.sort_order,
             status = COALESCE(excluded.status, status),
             status_text = COALESCE(excluded.status_text, status_text),
             response_time = COALESCE(excluded.response_time, response_time),
             response_size = COALESCE(excluded.response_size, response_size),
             response_data = COALESCE(excluded.response_data, response_data)`
        : `INSERT INTO collection_requests (id, collection_id, name, method, url, data, status, status_text, response_time, response_size, response_data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name, method = excluded.method, url = excluded.url, data = excluded.data,
             status = COALESCE(excluded.status, status),
             status_text = COALESCE(excluded.status_text, status_text),
             response_time = COALESCE(excluded.response_time, response_time),
             response_size = COALESCE(excluded.response_size, response_size),
             response_data = COALESCE(excluded.response_data, response_data)`,
      withOrder
        ? [req.id, req.collection_id, req.name, req.method, req.url, req.data ?? '{}', req.sort_order as number,
           req.status ?? null, req.status_text ?? null, req.response_time ?? null, req.response_size ?? null, req.response_data ?? null]
        : [req.id, req.collection_id, req.name, req.method, req.url, req.data ?? '{}',
           req.status ?? null, req.status_text ?? null, req.response_time ?? null, req.response_size ?? null, req.response_data ?? null]
    );
  _scheduleSave();
}

export function getCollectionRequestById(id: string): CollectionRequestRow | undefined {
  if (!_db) { return undefined; }
  const stmt = _db.prepare('SELECT id, collection_id, name, method, url, data, sort_order, status, status_text, response_time, response_size, response_data FROM collection_requests WHERE id = ?');
  stmt.bind([id]);
  let result: CollectionRequestRow | undefined;
  if (stmt.step()) { result = stmt.getAsObject() as unknown as CollectionRequestRow; }
  stmt.free();
  return result;
}

export function deleteCollectionRequest(id: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM collection_requests WHERE id = ?', [id]);
  _scheduleSave();
}

export function renameCollectionRequest(id: string, name: string): void {
  if (!_db) { return; }
  _db.run('UPDATE collection_requests SET name = ? WHERE id = ?', [name, id]);
  _scheduleSave();
}

// ────────────────────── Environments (dedicated table) ──────────────────────

export interface EnvironmentRow {
  id: string;
  name: string;
  variables: string; // JSON array
  is_active: number;
}

export function getAllEnvironments(): EnvironmentRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT id, name, variables, is_active FROM environments WHERE workspace_id = ? ORDER BY name');
  stmt.bind([activeWorkspaceId()]);
  const results: EnvironmentRow[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as EnvironmentRow);
  }
  stmt.free();
  return results;
}

export function upsertEnvironment(env: { id: string; name: string; variables: string; is_active: number }): void {
  if (!_db) { return; }
  _db.run(
    `INSERT INTO environments (id, name, variables, is_active, workspace_id, updated_at)
     VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, variables = excluded.variables, is_active = excluded.is_active, updated_at = excluded.updated_at`,
    [env.id, env.name, env.variables, env.is_active, activeWorkspaceId()]
  );
  _scheduleSave();
}

// ────────────────────── Themes ──────────────────────

/** Which of the two theme tables a call is about. */
export type ThemeKind = 'app' | 'terminal';

export interface ThemeRow {
  id: string;
  label: string;
  /** The whole palette, as it was written. Validated by whoever reads it. */
  payload: string;
  updated_at?: string;
}

/*
  The table name is chosen from a fixed pair rather than interpolated from the
  caller's string. It is the one place a kind reaches SQL, and a lookup cannot
  become an injection however the argument was obtained.
*/
const THEME_TABLE: Record<ThemeKind, string> = {
  app: 'daakia_themes',
  terminal: 'terminal_themes',
};

export function getThemes(kind: ThemeKind): ThemeRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare(`SELECT id, label, payload, updated_at FROM ${THEME_TABLE[kind]} ORDER BY label`);
  const results: ThemeRow[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as ThemeRow);
  }
  stmt.free();
  return results;
}

export function upsertTheme(kind: ThemeKind, theme: { id: string; label: string; payload: string }): void {
  if (!_db) { return; }
  _db.run(
    `INSERT INTO ${THEME_TABLE[kind]} (id, label, payload, updated_at)
     VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(id) DO UPDATE SET label = excluded.label, payload = excluded.payload, updated_at = excluded.updated_at`,
    [theme.id, theme.label, theme.payload]
  );
  _scheduleSave();
}

export function deleteTheme(kind: ThemeKind, id: string): void {
  if (!_db) { return; }
  _db.run(`DELETE FROM ${THEME_TABLE[kind]} WHERE id = ?`, [id]);
  _scheduleSave();
}

// ────────────────────── Scratchpads ──────────────────────

export interface ScratchpadFolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
}

export interface ScratchpadRow {
  id: string;
  folder_id: string;
  name: string;
  type: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export function getScratchpadFolders(): ScratchpadFolderRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT id, name, parent_id, sort_order FROM scratchpad_folders ORDER BY sort_order, created_at');
  const results: ScratchpadFolderRow[] = [];
  while (stmt.step()) results.push(stmt.getAsObject() as unknown as ScratchpadFolderRow);
  stmt.free();
  return results;
}

export function getScratchpads(): ScratchpadRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT id, folder_id, name, type, content, created_at, updated_at FROM scratchpads ORDER BY created_at');
  const results: ScratchpadRow[] = [];
  while (stmt.step()) results.push(stmt.getAsObject() as unknown as ScratchpadRow);
  stmt.free();
  return results;
}

export function upsertScratchpadFolder(folder: { id: string; name: string; parentId: string | null; sortOrder: number }): void {
  if (!_db) { return; }
  _db.run(
    `INSERT INTO scratchpad_folders (id, name, parent_id, sort_order) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id, sort_order = excluded.sort_order`,
    [folder.id, folder.name, folder.parentId, folder.sortOrder]
  );
  _scheduleSave();
}

export function deleteScratchpadFolders(ids: string[]): void {
  if (!_db || !ids.length) { return; }
  for (const id of ids) _db.run('DELETE FROM scratchpad_folders WHERE id = ?', [id]);
  _scheduleSave();
}

/** `updated_at` is the caller's: the webview stamps an edit when it is typed, not when the debounce lets it through. */
export function upsertScratchpad(pad: { id: string; folderId: string; name: string; type: string; content: string; updatedAt: string }): void {
  if (!_db) { return; }
  _db.run(
    `INSERT INTO scratchpads (id, folder_id, name, type, content, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET folder_id = excluded.folder_id, name = excluded.name, type = excluded.type,
       content = excluded.content, updated_at = excluded.updated_at`,
    [pad.id, pad.folderId, pad.name, pad.type, pad.content, pad.updatedAt]
  );
  _scheduleSave();
}

export function deleteScratchpad(id: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM scratchpads WHERE id = ?', [id]);
  _scheduleSave();
}

export function deleteEnvironment(id: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM environments WHERE id = ?', [id]);
  _scheduleSave();
}

export function setActiveEnvironment(envId: string | null): void {
  if (!_db) { return; }
  _db.run('UPDATE environments SET is_active = 0');
  if (envId) {
    _db.run('UPDATE environments SET is_active = 1 WHERE id = ?', [envId]);
  }
  _scheduleSave();
}

// ────────────────────── App Settings (dedicated table) ──────────────────────

export function getSetting<T>(key: string): T | undefined {
  if (!_db) { return undefined; }
  const stmt = _db.prepare('SELECT value FROM app_settings WHERE key = ?');
  stmt.bind([key]);
  let result: T | undefined;
  if (stmt.step()) {
    const row = stmt.getAsObject() as { value: string };
    result = JSON.parse(row.value) as T;
  }
  stmt.free();
  return result;
}

export function setSetting<T>(key: string, value: T): void {
  if (!_db) { return; }
  _db.run(
    'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
    [key, JSON.stringify(value)]
  );
  _scheduleSave();
}

export function deleteSetting(key: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM app_settings WHERE key = ?', [key]);
  _scheduleSave();
}

// ────────────────────── Cookies ──────────────────────

export interface CookieRow {
  id?: number;
  domain: string;
  path: string;
  name: string;
  value: string;
  expires?: string;
  http_only?: number;
  secure?: number;
  same_site?: string;
  created_at?: string;
}

export function getCookies(domain: string): CookieRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT * FROM cookies WHERE domain = ?');
  stmt.bind([domain]);
  const results: CookieRow[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as CookieRow);
  }
  stmt.free();
  return results;
}

export function upsertCookie(cookie: CookieRow): void {
  if (!_db) { return; }
  _db.run(`
    INSERT OR REPLACE INTO cookies (domain, path, name, value, expires, http_only, secure, same_site)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    cookie.domain,
    cookie.path || '/',
    cookie.name,
    cookie.value,
    cookie.expires ?? null,
    cookie.http_only ?? 0,
    cookie.secure ?? 0,
    cookie.same_site ?? null,
  ]);
  _scheduleSave();
}

export function deleteCookie(domain: string, name: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM cookies WHERE domain = ? AND name = ?', [domain, name]);
  _scheduleSave();
}

export function clearCookies(): void {
  if (!_db) { return; }
  _db.run('DELETE FROM cookies');
  _scheduleSave();
}

// ────────────────────── Mock Log ──────────────────────

export interface MockLogRow {
  id?: number;
  mock_server_id: string;
  method: string;
  path: string;
  query_params?: string;
  headers?: string;
  body?: string;
  matched_endpoint_id?: string;
  response_status?: number;
  response_time?: number;
  created_at?: string;
}

export function insertMockLog(entry: MockLogRow): void {
  if (!_db) { return; }
  _db.run(`
    INSERT INTO mock_request_log (mock_server_id, method, path, query_params, headers, body, matched_endpoint_id, response_status, response_time)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    entry.mock_server_id,
    entry.method,
    entry.path,
    entry.query_params ?? null,
    entry.headers ?? null,
    entry.body ?? null,
    entry.matched_endpoint_id ?? null,
    entry.response_status ?? null,
    entry.response_time ?? null,
  ]);
  _scheduleSave();
}

export function getMockLogs(serverId: string, limit = 100): MockLogRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare(
    'SELECT * FROM mock_request_log WHERE mock_server_id = ? ORDER BY created_at DESC LIMIT ?'
  );
  stmt.bind([serverId, limit]);
  const results: MockLogRow[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as MockLogRow);
  }
  stmt.free();
  return results;
}

// ────────────────────── AI Provider Keys ──────────────────────

/** Store an API key for a provider (uses KV table, collection 'ai_keys') */
export function setAiKey(providerId: string, token: string): void {
  upsert('ai_keys', providerId, { token });
}

/** Retrieve stored API key for a provider */
export function getAiKey(providerId: string): string | undefined {
  const record = findById<{ token: string }>('ai_keys', providerId);
  return record?.token;
}

/** Delete stored API key for a provider */
export function deleteAiKey(providerId: string): void {
  remove('ai_keys', providerId);
}

/** Get all stored API keys as a map of providerId → token */
export function getAllAiKeys(): Record<string, string> {
  const all = readCollection<{ token: string }>('ai_keys');
  return Object.fromEntries(Object.entries(all).map(([id, v]) => [id, v.token]));
}

// ────────────────────── AI Chat Sessions ──────────────────────

export interface AiChatSession {
  id: string;
  title: string;
  provider: string;
  model: string;
  messages: string; // JSON-serialized AiMessage[]
  created_at?: string;
  updated_at?: string;
}

export function saveAiChatSession(session: Omit<AiChatSession, 'created_at' | 'updated_at'>): void {
  upsert('ai_chat_sessions', session.id, session);
}

export function loadAiChatSessions(limit = 50): AiChatSession[] {
  if (!_db) { return []; }
  const all = findAll<AiChatSession>('ai_chat_sessions');
  return all.slice(0, limit);
}

export function deleteAiChatSession(id: string): void {
  remove('ai_chat_sessions', id);
}

export function searchAiChatSessions(query: string): AiChatSession[] {
  const all = findAll<AiChatSession>('ai_chat_sessions');
  const q = query.toLowerCase();
  return all.filter(s =>
    s.title.toLowerCase().includes(q) ||
    s.provider.toLowerCase().includes(q) ||
    s.model.toLowerCase().includes(q)
  );
}

// ────────────────────── AI Feature Flags ──────────────────────

// ── AiFeatureFlags ─────────────────────────────────────────────────────────────
// ALL keys must match the webview ai-features-store.ts AiFeatureFlags interface.
// tier: 'free' | 'premium' | 'enterprise' — reserved for future premium gating.

export interface AiFeatureFlags {
  // Core AI
  masterAgent: boolean;
  errorDiagnosis: boolean;
  smartRetryAdvisor: boolean;
  // Response Explain & Follow-ups (per protocol)
  explainRest: boolean;
  followUpsRest: boolean;
  explainGraphql: boolean;
  followUpsGraphql: boolean;
  explainSoap: boolean;
  followUpsSoap: boolean;
  explainGrpc: boolean;
  followUpsGrpc: boolean;
  // Response actions
  assertGeneration: boolean;
  schemaRest: boolean;
  schemaGraphql: boolean;
  schemaSoap: boolean;
  schemaGrpc: boolean;
  semanticValidator: boolean;
  responseTransformer: boolean;
  patternBaseline: boolean;
  recordBaseline: boolean;
  responseDiff: boolean;
  // Request helpers
  headerAutocomplete: boolean;
  bodyGenerator: boolean;
  requestNamer: boolean;
  requestFuzzer: boolean;
  dataGenerator: boolean;
  preflightCheck: boolean;
  // Script & dev helpers
  contractTestGenerator: boolean;
  scriptAutocomplete: boolean;
  // Collection AI Actions (one flag per action)
  extractVariables: boolean;
  organizeWithAi: boolean;
  buildApiFlow: boolean;
  testWithAiAgent: boolean;
  generateChangelog: boolean;
  dependencyGraph: boolean;
  checkCompliance: boolean;
  generateSdk: boolean;
  optimizeRequests: boolean;
  regressionDetector: boolean;
  importFromScreenshot: boolean;
  importFromLogs: boolean;
  describeWorkflow: boolean;
  generateScenario: boolean;
  reverseEngineer: boolean;
  // Mock AI
  mockAiGenerate: boolean;
  aiScenarioManager: boolean;
  // AI Chat & Panels
  daakiaAiChat: boolean;
  // GraphQL AI (Sprint 8)
  gqlQueryBuilder: boolean;
  gqlSchemaExplainer: boolean;
  gqlFederation: boolean;
  // gRPC / SOAP AI (Sprint 8)
  grpcProtoExplainer: boolean;
  soapWsdlExplainer: boolean;
  soapToRest: boolean;
  // Realtime AI (Sprint 9)
  wsTrafficAnalyzer: boolean;
  sseTrafficAnalyzer: boolean;
  sseEventSuggester: boolean;
  mqttTopicSuggester: boolean;
  sioTrafficAnalyzer: boolean;
  // MCP & Platform AI (Sprint 10)
  mcpPromptBuilder: boolean;
  openApiGenerator: boolean;
  securityAudit: boolean;
  mockIntelligence: boolean;
  postmanTranslator: boolean;
  webhookDebugger: boolean;
  requestClustering: boolean;
  // Agents & Autonomous Intelligence (Sprint 11)
  autoDiscovery: boolean;
  sequenceComposer: boolean;
  regressionGuardian: boolean;
  apiChangelogMonitor: boolean;
  // Analytics, Security & Documentation (Sprint 12)
  intelligenceDashboard: boolean;
  compatibilityScorer: boolean;
  smartTestSuiteGen: boolean;
  deepSecurityAudit: boolean;
  docAutoGenerator: boolean;
  apiKnowledgeGraph: boolean;
  contractNegotiator: boolean;
  collectionOptimizer: boolean;
  // Multi-Agent Orchestration & Adaptive Mock Intelligence (Sprint 14)
  crossProtocolOrchestrator: boolean;
  chaosEngineeringPlanner: boolean;
  adaptiveMockLearning: boolean;
  aiScenarioComposer: boolean;
  // Additional platform/request features
  nlRequestBuilder: boolean;
  performanceAnomalyDetector: boolean;
  liveTrafficMirror: boolean;
  adaptiveLoadTester: boolean;
  schemaDriftMonitor: boolean;
}

export const DEFAULT_AI_FEATURES: AiFeatureFlags = {
  masterAgent: true,
  errorDiagnosis: true,
  smartRetryAdvisor: true,
  explainRest: true,
  followUpsRest: true,
  explainGraphql: true,
  followUpsGraphql: true,
  explainSoap: true,
  followUpsSoap: true,
  explainGrpc: true,
  followUpsGrpc: true,
  assertGeneration: true,
  schemaRest: true,
  schemaGraphql: true,
  schemaSoap: true,
  schemaGrpc: true,
  semanticValidator: true,
  responseTransformer: true,
  patternBaseline: true,
  recordBaseline: true,
  responseDiff: true,
  headerAutocomplete: true,
  bodyGenerator: true,
  requestNamer: true,
  requestFuzzer: true,
  dataGenerator: true,
  preflightCheck: true,
  contractTestGenerator: true,
  scriptAutocomplete: true,
  extractVariables: true,
  organizeWithAi: true,
  buildApiFlow: true,
  testWithAiAgent: true,
  generateChangelog: true,
  dependencyGraph: true,
  checkCompliance: true,
  generateSdk: true,
  optimizeRequests: true,
  regressionDetector: true,
  importFromScreenshot: true,
  importFromLogs: true,
  describeWorkflow: true,
  generateScenario: true,
  reverseEngineer: true,
  mockAiGenerate: true,
  aiScenarioManager: true,
  daakiaAiChat: true,
  gqlQueryBuilder: true,
  gqlSchemaExplainer: true,
  gqlFederation: true,
  grpcProtoExplainer: true,
  soapWsdlExplainer: true,
  soapToRest: true,
  wsTrafficAnalyzer: true,
  sseTrafficAnalyzer: true,
  sseEventSuggester: true,
  mqttTopicSuggester: true,
  sioTrafficAnalyzer: true,
  mcpPromptBuilder: true,
  openApiGenerator: true,
  securityAudit: true,
  mockIntelligence: true,
  postmanTranslator: true,
  webhookDebugger: true,
  requestClustering: true,
  autoDiscovery: true,
  sequenceComposer: true,
  regressionGuardian: true,
  apiChangelogMonitor: true,
  intelligenceDashboard: true,
  compatibilityScorer: true,
  smartTestSuiteGen: true,
  deepSecurityAudit: true,
  docAutoGenerator: true,
  apiKnowledgeGraph: true,
  contractNegotiator: true,
  collectionOptimizer: true,
  crossProtocolOrchestrator: true,
  chaosEngineeringPlanner: true,
  adaptiveMockLearning: true,
  aiScenarioComposer: true,
  nlRequestBuilder: true,
  performanceAnomalyDetector: true,
  liveTrafficMirror: true,
  adaptiveLoadTester: true,
  schemaDriftMonitor: true,
};

// ── daakia_ai_feature table CRUD ───────────────────────────────────────────────
// Each AI feature is a row: key TEXT PK | enabled INTEGER | tier TEXT
// tier is reserved for premium/enterprise gating (future).

/** Seed the daakia_ai_feature table from defaults.
 *  Idempotent — only inserts rows that don't already exist.
 *  On first run, migrates any existing aiFeatures JSON blob from the kv settings table. */
export function seedAiFeatureDefaults(): void {
  if (!_db) return;
  const countResult = _db.exec('SELECT COUNT(*) as c FROM daakia_ai_feature');
  const count = (countResult[0]?.values[0]?.[0] as number) ?? 0;
  if (count === 0) {
    // Migrate from old JSON blob if present
    const legacy = getSetting<Partial<AiFeatureFlags>>('aiFeatures');
    const merged: AiFeatureFlags = { ...DEFAULT_AI_FEATURES, ...(legacy || {}) };
    for (const [key, enabled] of Object.entries(merged)) {
      _db.run('INSERT OR IGNORE INTO daakia_ai_feature (key, enabled) VALUES (?, ?)', [key, enabled ? 1 : 0]);
    }
  } else {
    // Ensure any new keys added since last startup are inserted with their defaults
    for (const [key, enabled] of Object.entries(DEFAULT_AI_FEATURES)) {
      _db.run('INSERT OR IGNORE INTO daakia_ai_feature (key, enabled) VALUES (?, ?)', [key, enabled ? 1 : 0]);
    }
  }
  _scheduleSave();
}

export function getAiFeatures(): AiFeatureFlags {
  if (!_db) return { ...DEFAULT_AI_FEATURES };
  const result = _db.exec('SELECT key, enabled FROM daakia_ai_feature');
  if (!result.length || !result[0].values.length) {
    seedAiFeatureDefaults();
    return { ...DEFAULT_AI_FEATURES };
  }
  const flags: Partial<AiFeatureFlags> = {};
  for (const row of result[0].values) {
    flags[row[0] as keyof AiFeatureFlags] = (row[1] as number) === 1;
  }
  return { ...DEFAULT_AI_FEATURES, ...flags };
}

export function setAiFeatures(flags: AiFeatureFlags): void {
  if (!_db) return;
  for (const [key, enabled] of Object.entries(flags)) {
    _db.run('INSERT OR REPLACE INTO daakia_ai_feature (key, enabled) VALUES (?, ?)', [key, enabled ? 1 : 0]);
  }
  _scheduleSave();
}

// ────────────────────── AI Prompt Templates ──────────────────────

export function getAiPromptTemplates(): Record<string, string> {
  return getSetting<Record<string, string>>('aiPromptTemplates') ?? {};
}

export function setAiPromptTemplates(templates: Record<string, string>): void {
  setSetting('aiPromptTemplates', templates);
}

// ────────────────────── Daakia AI Conversation ──────────────────────

export interface AiConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export function saveAiConversation(messages: AiConversationMessage[]): void {
  setSetting('aiConversation', messages);
}

export function loadAiConversation(): AiConversationMessage[] {
  return getSetting<AiConversationMessage[]>('aiConversation') ?? [];
}

export function clearAiConversation(): void {
  setSetting('aiConversation', []);
}

// ────────────────────── Table Info (Dev Tools) ──────────────────────

export interface TableInfo {
  name: string;
  count: number;
}

export function getTableList(): TableInfo[] {
  if (!_db) { return []; }
  const stmt = _db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  const tables: string[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as { name: string };
    tables.push(row.name);
  }
  stmt.free();

  return tables.map(name => {
    const cStmt = _db!.prepare(`SELECT COUNT(*) as count FROM "${name}"`);
    cStmt.step();
    const row = cStmt.getAsObject() as { count: number };
    cStmt.free();
    return { name, count: row.count };
  });
}

export function getTableRows(tableName: string, limit = 100, offset = 0): unknown[] {
  if (!_db) { return []; }
  // Sanitize table name to prevent SQL injection
  const validTables = getTableList().map(t => t.name);
  if (!validTables.includes(tableName)) { return []; }
  const stmt = _db.prepare(`SELECT * FROM "${tableName}" LIMIT ? OFFSET ?`);
  stmt.bind([limit, offset]);
  const results: unknown[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

export function deleteRows(tableName: string, ids: number[]): void {
  if (!_db || ids.length === 0) { return; }
  const validTables = getTableList().map(t => t.name);
  if (!validTables.includes(tableName)) { return; }
  const placeholders = ids.map(() => '?').join(',');
  _db.run(`DELETE FROM "${tableName}" WHERE id IN (${placeholders})`, ids);
  _scheduleSave();
}

// ────────────────────── AI Conversations ──────────────────────

export interface AiConversationRow {
  id: string;
  title: string;
  provider: string;
  model: string;
  messages: string; // JSON stringified AiMessage[]
  message_count: number;
  token_total: number;
  created_at: string;
  updated_at: string;
  /** In the list only: 1 when an answer in it searched dk8s or ran kubectl. */
  dk8s?: number;
}

export function upsertAiConversation(row: Omit<AiConversationRow, 'created_at' | 'updated_at'>): void {
  if (!_db) { return; }
  _db.run(
    `INSERT INTO ai_conversations (id, title, provider, model, messages, message_count, token_total, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(id) DO UPDATE SET
       title         = excluded.title,
       provider      = excluded.provider,
       model         = excluded.model,
       messages      = excluded.messages,
       message_count = excluded.message_count,
       token_total   = excluded.token_total,
       updated_at    = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    [row.id, row.title, row.provider, row.model, row.messages, row.message_count, row.token_total]
  );
  _scheduleSave();
}

export function getAiConversations(limit = 50): AiConversationRow[] {
  if (!_db) { return []; }
  const stmt = _db.prepare(
    `SELECT id, title, provider, model, message_count, token_total, created_at, updated_at,
            instr(messages, 'dk8s-search') > 0 AS dk8s
     FROM ai_conversations ORDER BY updated_at DESC LIMIT ?`
  );
  stmt.bind([limit]);
  const rows: AiConversationRow[] = [];
  while (stmt.step()) {
    const r = stmt.getAsObject() as unknown as AiConversationRow;
    r.messages = '[]'; // don't send full messages in list — loaded on demand
    rows.push(r);
  }
  stmt.free();
  return rows;
}

export function getAiConversationById(id: string): AiConversationRow | null {
  if (!_db) { return null; }
  const stmt = _db.prepare('SELECT * FROM ai_conversations WHERE id = ?');
  stmt.bind([id]);
  const row = stmt.step() ? (stmt.getAsObject() as unknown as AiConversationRow) : null;
  stmt.free();
  return row;
}

export function deleteAiConversation(id: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM ai_conversations WHERE id = ?', [id]);
  _scheduleSave();
}

export function clearAiConversations(): void {
  if (!_db) { return; }
  _db.run('DELETE FROM ai_conversations');
  _scheduleSave();
}

// ────────────────────── DB Explorer (7.4) ──────────────────────

export interface DbTableInfo {
  name: string;
  rowCount: number;
  columns: string[];
}

export function getDbTables(): DbTableInfo[] {
  if (!_db) { return []; }
  const stmt = _db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`);
  const tables: DbTableInfo[] = [];
  while (stmt.step()) {
    const { name } = stmt.getAsObject() as { name: string };
    // Get columns
    const colStmt = _db.prepare(`PRAGMA table_info(${name})`);
    const columns: string[] = [];
    while (colStmt.step()) {
      const col = colStmt.getAsObject() as { name: string };
      columns.push(col.name);
    }
    colStmt.free();
    // Get row count
    const countStmt = _db.prepare(`SELECT COUNT(*) as cnt FROM ${name}`);
    countStmt.step();
    const { cnt } = countStmt.getAsObject() as { cnt: number };
    countStmt.free();
    tables.push({ name, rowCount: cnt, columns });
  }
  stmt.free();
  return tables;
}

export function getDbTableRows(tableName: string, limit = 100, offset = 0): Record<string, unknown>[] {
  if (!_db) { return []; }
  // Validate table name (only allow alphanumeric + underscore to prevent injection)
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName)) { return []; }
  const stmt = _db.prepare(`SELECT * FROM ${tableName} LIMIT ? OFFSET ?`);
  stmt.bind([limit, offset]);
  const rows: Record<string, unknown>[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as Record<string, unknown>);
  }
  stmt.free();
  return rows;
}

export function deleteDbRow(tableName: string, pkCol: string, pkVal: unknown): void {
  if (!_db) { return; }
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName) || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(pkCol)) { return; }
  _db.run(`DELETE FROM ${tableName} WHERE ${pkCol} = ?`, [pkVal as string | number]);
  _scheduleSave();
}

// ────────────────────── Trash Bin (soft delete) ──────────────────────
//
// Scope is deliberately limited to the same 4 categories git-sync covers —
// history, collections (+ their requests), mock servers, environments. Audit
// logs, cookies, AI conversations, and script console logs are never routed
// through here; they stay hard-deleted, same as before.

/* `sync_snapshot`: what a Git Sync restore replaced, so the restore can be undone. */
export type TrashCategory = 'history' | 'collection' | 'collection_request' | 'mock_server' | 'environment' | 'sync_snapshot';

export interface TrashEntry {
  id: string;
  category: TrashCategory;
  original_id: string;
  group_id: string | null;
  label: string;
  data: string;
  deleted_at: string;
  expires_at: string;
  /** Where it was deleted from. Null on entries from before this was recorded. */
  workspace_id?: string | null;
}

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Archives one item into the bin. `groupId` links entries deleted together (a cascading
 * collection delete, a "clear history" sweep) so they can be listed/restored as one unit. */
export function insertTrashEntry(category: TrashCategory, originalId: string, label: string, data: unknown, groupId?: string): void {
  if (!_db) { return; }
  const now = new Date();
  const deletedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + TRASH_RETENTION_MS).toISOString();
  _db.run(
    'INSERT INTO trash_bin (id, category, original_id, group_id, label, data, deleted_at, expires_at, workspace_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), category, originalId, groupId ?? null, label, JSON.stringify(data), deletedAt, expiresAt, activeWorkspaceId()]
  );
  _scheduleSave();
}

export function getTrashEntries(category?: TrashCategory): TrashEntry[] {
  if (!_db) { return []; }
  const stmt = category
    ? _db.prepare('SELECT * FROM trash_bin WHERE category = ? ORDER BY deleted_at DESC')
    : _db.prepare('SELECT * FROM trash_bin ORDER BY deleted_at DESC');
  if (category) stmt.bind([category]);
  const results: TrashEntry[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as TrashEntry);
  }
  stmt.free();
  return results;
}

export function getTrashEntry(id: string): TrashEntry | undefined {
  if (!_db) { return undefined; }
  const stmt = _db.prepare('SELECT * FROM trash_bin WHERE id = ?');
  stmt.bind([id]);
  let result: TrashEntry | undefined;
  if (stmt.step()) { result = stmt.getAsObject() as unknown as TrashEntry; }
  stmt.free();
  return result;
}

export function getTrashGroup(groupId: string): TrashEntry[] {
  if (!_db) { return []; }
  const stmt = _db.prepare('SELECT * FROM trash_bin WHERE group_id = ? ORDER BY deleted_at ASC');
  stmt.bind([groupId]);
  const results: TrashEntry[] = [];
  while (stmt.step()) { results.push(stmt.getAsObject() as unknown as TrashEntry); }
  stmt.free();
  return results;
}

export function getTrashCounts(): Record<string, number> {
  if (!_db) { return {}; }
  const stmt = _db.prepare('SELECT category, COUNT(*) as cnt FROM trash_bin GROUP BY category');
  const counts: Record<string, number> = {};
  while (stmt.step()) {
    const row = stmt.getAsObject() as { category: string; cnt: number };
    counts[row.category] = row.cnt;
  }
  stmt.free();
  return counts;
}

export function deleteTrashEntry(id: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM trash_bin WHERE id = ?', [id]);
  _scheduleSave();
}

export function deleteTrashGroup(groupId: string): void {
  if (!_db) { return; }
  _db.run('DELETE FROM trash_bin WHERE group_id = ?', [groupId]);
  _scheduleSave();
}

export function emptyTrash(category?: TrashCategory): void {
  if (!_db) { return; }
  if (category) { _db.run('DELETE FROM trash_bin WHERE category = ?', [category]); }
  else { _db.run('DELETE FROM trash_bin'); }
  _scheduleSave();
}

/** Deletes every entry past its 30-day expiry. Call on activation (and periodically for
 * long-running sessions) — there's no background timer independent of the extension host. */
export function purgeExpiredTrash(): number {
  if (!_db) { return 0; }
  const now = new Date().toISOString();
  const countStmt = _db.prepare('SELECT COUNT(*) as cnt FROM trash_bin WHERE expires_at < ?');
  countStmt.bind([now]);
  countStmt.step();
  const { cnt } = countStmt.getAsObject() as { cnt: number };
  countStmt.free();
  if (cnt > 0) {
    _db.run('DELETE FROM trash_bin WHERE expires_at < ?', [now]);
    _scheduleSave();
  }
  return cnt;
}
