import { Database } from "better-sqlite3";
import { ClubData } from "./fetch-data";

let db: Database;

export function initialiseState(database: Database) {
  db = database;
}

export function cacheClubState(
  clubId: string,
  data: ClubData
) {
  if (!db) throw new Error("Database not initialised");

  db.prepare(`
    INSERT INTO club_state (club_id, pulled_data, timestamp)
    VALUES (?, ?, ?)
    ON CONFLICT(club_id)
    DO UPDATE SET
      pulled_data = excluded.pulled_data,
      timestamp = excluded.timestamp
  `).run(
    clubId,
    JSON.stringify(data),
    Date.now()
  );

  console.log(`💾 State updated for club: ${clubId}`);
}

export type ClubEventView = {
  club_id: string;
  club_name: string;
  event_id: string | null;
  event_name: string | null;
  event_description: string | null;
  event_venue: string | null;
  event_timestamp: number | null;
};

export function getAllClubEvents(): ClubEventView[] {
  if (!db) return [];

  const rows = db
    .prepare(`
      SELECT 
        ci.club_id, 
        ci.club_name, 
        cs.pulled_data 
      FROM club_identity ci
      LEFT JOIN club_state cs ON ci.club_id = cs.club_id
    `)
    .all();

  const results: ClubEventView[] = [];

  for (const row of rows as any[]) {
      if (row.pulled_data) {
          try {
              const data = JSON.parse(row.pulled_data) as ClubData;
              if (data.events && Array.isArray(data.events)) {
                  for (const evt of data.events) {
                      results.push({
                          club_id: row.club_id,
                          club_name: row.club_name,
                          event_id: evt.event_id,
                          event_name: evt.event_name,
                          event_description: evt.event_description,
                          event_venue: evt.event_venue,
                          event_timestamp: evt.event_timestamp
                      });
                  }
                  continue;
              }
          } catch (e) {
             // invalid data
          }
      }
      
      // If no valid data/events, push a placeholder/empty entry for the club
      // (Optional: depending on whether we want to see empty clubs. 
      //  Original requirement implies seeing club status. Let's keep one entry if no events found?)
      //  Actually, if it's an event list, usually empty list means no rows. 
      //  But let's stick to returning events. 
  }

  return results;
}
