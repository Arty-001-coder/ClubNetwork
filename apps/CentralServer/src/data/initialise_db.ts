import DatabaseConstructor, { Database } from "better-sqlite3";

// Keep a reference to the db
export let db: Database;

export function intialiseDB(){
    db=new DatabaseConstructor('./src/data/database.db');

    db.pragma('journal_mode = WAL');

     db.exec(`
    CREATE TABLE IF NOT EXISTS club_identity (
      club_id TEXT PRIMARY KEY,
      club_name TEXT NOT NULL,
      club_secret TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS device_identity (
      device_id TEXT PRIMARY KEY,
      roll_no TEXT NOT NULL,
      club_id TEXT NOT NULL,
      online INTEGER NOT NULL,
      active INTEGER NOT NULL,
      FOREIGN KEY (club_id) REFERENCES club_identity(club_id),
      CHECK (active = 0 OR online = 1)
    );

    CREATE TABLE IF NOT EXISTS club_state (
      club_id TEXT PRIMARY KEY,
      pulled_data TEXT NOT NULL,
      timestamp INTEGER NOT NULL,
      FOREIGN KEY (club_id) REFERENCES club_identity(club_id)
    );

    CREATE TABLE IF NOT EXISTS create_requests (
      request_id TEXT PRIMARY KEY,
      club_name TEXT NOT NULL,
      club_secret TEXT NOT NULL,
      creator_name TEXT NOT NULL,
      status TEXT DEFAULT 'pending'
    );
  `);

  try {
    db.prepare("ALTER TABLE device_identity ADD COLUMN roll_no TEXT").run();
    console.log("✅ Migrated device_identity table (added roll_no)");
  } catch (err: any) {
    if (!err.message.includes("duplicate column name")) {
        console.warn("⚠️ Migration warning:", err.message);
    }
  }

  try {
    db.prepare("ALTER TABLE create_requests ADD COLUMN status TEXT DEFAULT 'pending'").run();
    console.log("✅ Migrated create_requests table (added status)");
  } catch (err: any) {
    if (!err.message.includes("duplicate column name")) {
        console.warn("⚠️ Migration warning (create_requests):", err.message);
    }
  }

  return db;
}
