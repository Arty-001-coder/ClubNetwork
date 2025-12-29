// src/clubs/auth.ts
import { Database } from "better-sqlite3";
import { v4 as uuidv4 } from "uuid";

type AuthResult =
  | {
      success: true;
      clubId: string;
      deviceId: string;
      role: "club";
      active: boolean; // Is this the chosen active device?
    }
  | {
      success: false;
    };

let db: Database;

export function initialiseAuth(database: Database) {
  db = database;
}

export function authenticateClub(
  clubSecret: string,
  rollNo: string
): AuthResult {
  const club = db
    .prepare("SELECT club_id FROM club_identity WHERE club_secret = ?")
    .get(clubSecret) as { club_id: string } | undefined;

  if (!club) return { success: false };

  const clubId = club.club_id;
  
  // 1. Check if this roll_no already has a device_id
  const existingDevice = db.prepare(
      "SELECT device_id FROM device_identity WHERE club_id = ? AND roll_no = ?"
  ).get(clubId, rollNo) as { device_id: string } | undefined;

  let finalDeviceId = existingDevice ? existingDevice.device_id : uuidv4();

  // Check if there is ALREADY an active device for this club
  const existingActive = db
    .prepare(
      "SELECT device_id FROM device_identity WHERE club_id = ? AND active = 1"
    )
    .get(clubId);

  // If no active device exists, THIS one becomes active
  const shouldBeActive = !existingActive;

  // Upsert device state
  db.prepare(`
    INSERT INTO device_identity (device_id, club_id, online, active, roll_no)
    VALUES (?, ?, 1, ?, ?)
    ON CONFLICT(device_id)
    DO UPDATE SET
      online = 1,
      active = CASE 
        WHEN active = 1 THEN 1  -- Keep active if it was already
        ELSE excluded.active    -- Otherwise use new calculated status
      END
  `).run(finalDeviceId, clubId, shouldBeActive ? 1 : 0, rollNo);

  return {
    success: true,
    clubId,
    deviceId: finalDeviceId,
    role: "club",
    active: shouldBeActive,
  };
}

/**
 * Promoting a specific device to active (e.g. if the active one disconnects)
 * This logic will be called by the router/socket-handler when connections drop.
 */
export function promoteNextActiveDevice(clubId: string): string | null {
  // Find another online device
  const candidate = db
    .prepare(
      "SELECT device_id FROM device_identity WHERE club_id = ? AND online = 1 LIMIT 1"
    )
    .get(clubId) as { device_id: string } | undefined;

  if (candidate) {
    db.prepare(
      "UPDATE device_identity SET active = 1 WHERE device_id = ?"
    ).run(candidate.device_id);
    console.log(`🔌 Promoted new active device: ${candidate.device_id}`);
    return candidate.device_id;
  }

  return null;
}

export function setDeviceOffline(deviceId: string) {
    db.prepare(
        "UPDATE device_identity SET online = 0, active = 0 WHERE device_id = ?"
    ).run(deviceId);
}
