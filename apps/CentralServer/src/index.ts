// src/index.ts
import { intialiseDB } from "./data/initialise_db";
import { initialiseAuth } from "./clubs/auth";
import { initialiseState } from "./clubs/state";
// import { initialiseAdmin } from "./clubs/admin";
import { startServer } from "./network/port";

async function bootstrap() {
  console.log("🚀 Starting Central Server...");

  // 1. Initialise Database
  const db = intialiseDB();
  console.log("✅ Database initialized");

  // 2. Initialise Modules
  initialiseAuth(db);
  initialiseState(db);
  // initialiseAdmin(db); // Removed

  // 3. Reset Device Status
  // Since server restarted, all active connections are gone.
  // We must mark all devices as offline/inactive until they reconnect.
  db.prepare("UPDATE device_identity SET online = 0, active = 0").run();
  console.log("✅ Device status reset (all offline)");

  // 4. Start Server
  startServer();
}

bootstrap().catch((err) => {
  console.error("❌ Fatal startup error:", err);
  process.exit(1);
});
