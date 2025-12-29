// src/network/router.ts
import WebSocket from "ws";
import { v4 as uuidv4 } from "uuid";
import { db } from "../data/initialise_db";
import { fetchClubData } from "../clubs/fetch-data";
import { getAllClubEvents, cacheClubState } from "../clubs/state";
import { 
  ConnectionContext, 
  setActiveClubSocket, 
  getActiveClubSocket, // Need this imported
  removeActiveClubSocket, 
  addAdminSocket, 
  removeAdminSocket, 
  broadcastToAdmins,
  getDeviceSocket,
  registerDeviceSocket
} from "./port";
import {
  authenticateClub,
  promoteNextActiveDevice,
  setDeviceOffline,
} from "../clubs/auth";

type RouterInput = {
  socket: any;
  context: ConnectionContext;
  message: any;
};

export function routeMessage({ socket, context, message }: RouterInput) {
  // 1. Handle Disconnects
  if (message.kind === "disconnect") {
    handleDisconnect(socket, context);
    return;
  }

  // 2. Handshakes
  if (message.kind === "handshake" || message.kind === "request_creation" || message.kind === "check_request_status" || message.kind === "p2p_handshake") {
    handleClubHandshake(socket, context, message);
    return;
  }
  if (message.kind === "admin_handshake") {
    handleAdminHandshake(socket, context, message);
    return;
  }
  if (message.kind === "calendar_handshake") {
    handleCalendarHandshake(socket, context);
    return;
  }

  // 3. Authentication Gate
  if (!context.role) {
    if (socket.readyState === 1) { 
       socket.send(JSON.stringify({ error: "Unauthenticated" }));
    }
    return;
  }

  // 4. Message Routing
  if (context.role === "admin") {
    handleAdminMessage(socket, message);
  } else {
    handleClubMessage(context, message);
  }
}

// Helper for sync workflow
function performSync(clubId: string) {
  console.log(`🔄 Syncing data for club ${clubId}...`);
  fetchClubData(clubId)
    .then((data) => {
      cacheClubState(clubId, data);
      
      // Broadcast update to admins
      const allEvents = getAllClubEvents();
      broadcastToAdmins({ kind: "full_state", events: allEvents });
      console.log(`✅ Sync complete for ${clubId}`);
    })
    .catch((err) => {
      console.error(`❌ Failed to sync club ${clubId}:`, err);
    });
}

// Helper to find online peers for a club
function getOnlinePeers(clubId: string, excludeDeviceId: string) {
    return db.prepare("SELECT device_id FROM device_identity WHERE club_id = ? AND online = 1 AND device_id != ?").all(clubId, excludeDeviceId)
             .map((row: any) => row.device_id);
}

function handleClubMessage(context: ConnectionContext, message: any) {
  const { clubId, deviceId } = context;
  if (!clubId || !deviceId) return; // Must be auth'd

  switch (message.kind) {
    case "p2p_handshake":
       // Although already authenticated (role=club), the client might send this again or init from P2P script.
       // Actually, the P2P script sends this as a separate flow? No, reusing same socket.
       // Wait, if reusing same socket, context is already set.
       // The P2P script uses "signalingSocket" which IS the main socket.
       // So we just return the peers.
       
       const peers = getOnlinePeers(clubId, deviceId);
       getActiveClubSocket(clubId)?.send(JSON.stringify({ // Send via socket directly
           kind: "p2p_handshake_response",
           success: true,
           club_id: clubId,
           device_id: deviceId,
           peers: peers
       }));
       // If using the `socket` object from arguments, we can reply directly. 
       // But here we are in handleClubMessage which doesn't take socket arg, only context.
       // We should prob pass socket to handleClubMessage or rely on registered sockets.
       // Since we just registered it in handshake, we can use getDeviceSocket(deviceId).
       getDeviceSocket(deviceId)?.send(JSON.stringify({
           kind: "p2p_handshake_response",
           success: true,
           club_id: clubId,
           device_id: deviceId,
           peers: peers
       }));
       break;

    case "p2p_signal":
       const { target, signal } = message;
       if (!target || !signal) return;
       
       console.log(`� Routing Signal from ${deviceId} -> ${target} (${signal.type})`);
       
       const targetSocket = getDeviceSocket(target);
       if (targetSocket && targetSocket.readyState === WebSocket.OPEN) {
           targetSocket.send(JSON.stringify({
               kind: "p2p_signal",
               sender: deviceId,
               signal: signal
           }));
       } else {
           console.warn(`⚠️ Target peer ${target} unreachable for signal.`);
       }
       break;

    case "DATA_CHANGED":
      // 1. Validate Intent Structure
      if (!message.club_id) {
          console.warn(`⚠️ Invalid DATA_CHANGED from ${clubId}: Missing club_id payload. Ignoring.`);
          return;
      }

      // 2. Authorization Check
      if (message.club_id !== clubId) {
          console.warn(`⚠️ Unauthorized DATA_CHANGED form ${clubId}: Tried to update ${message.club_id}. Ignoring.`);
          return;
      }

      console.log(`📣 DATA_CHANGED received from club ${clubId} (Valid)`);
      
      // 3. Execute Sync
      performSync(clubId);
      break;

    case "club_data":
      // Handled by fetchClubData promise listener
      break;

    default:
      console.warn(`Unknown club message: ${message.kind}`);
  }
}

// Helper to get all pending requests
function getAllRequests() {
   return db.prepare("SELECT * FROM create_requests WHERE status = 'pending'").all();
}

function getAllClubs() {
   return db.prepare("SELECT * FROM club_identity").all();
}

function handleAdminMessage(socket: any, message: any) {
  switch (message.kind) {
    case "operation":
      const { op, club_id, event_id, message: msgContent } = message;
      
      const ALLOWED_OPS = ["EVENT_ACCEPTED", "EVENT_REJECTED", "EVENT_NOTIFICATION", "APPROVE_CLUB", "REJECT_CLUB"];

      if (!ALLOWED_OPS.includes(op)) {
          console.warn(`⚠️ Invalid Admin Operation: ${op}. Ignoring.`);
          return;
      }

      // Handle Club Creation Ops
      if (op === "APPROVE_CLUB" || op === "REJECT_CLUB") {
          // Here club_id refers to the request_id passed from frontend
          const requestId = club_id; 
          if (!requestId) return;

          const request: any = db.prepare("SELECT * FROM create_requests WHERE request_id = ?").get(requestId);
          if (!request) {
               console.warn(`Request ${requestId} not found.`);
               return;
          }

          if (op === "APPROVE_CLUB") {
               const newClubId = uuidv4(); // Generate new Club ID
               try {
                   db.prepare("INSERT INTO club_identity (club_id, club_name, club_secret) VALUES (?, ?, ?)").run(newClubId, request.club_name, request.club_secret);
                   db.prepare("UPDATE create_requests SET status = 'approved' WHERE request_id = ?").run(requestId);
                   console.log(`✅ Approved club: ${request.club_name} (${newClubId})`);
               } catch (e) {
                   console.error("Failed to create club:", e);
               }
          } else {
               db.prepare("UPDATE create_requests SET status = 'rejected' WHERE request_id = ?").run(requestId);
               console.log(`❌ Rejected club request: ${request.club_name}`);
          }
          
          // Refresh lists
          broadcastToAdmins({ 
              kind: "full_state", 
              events: getAllClubEvents(),
              requests: getAllRequests(),
              clubs: getAllClubs()
          });
          return;
      }

      if (!club_id || !event_id) {
           console.warn(`⚠️ Invalid Admin Operation ${op}: Missing club_id or event_id. Ignoring.`);
           return;
      }
      
      console.log(`👮 Admin Operation: ${op} for ${club_id} (Event: ${event_id})`);

      try {
        const targetSocket = getActiveClubSocket(club_id);
        if (!targetSocket || targetSocket.readyState !== WebSocket.OPEN) {
            throw new Error("Club offline or not found");
        }
        
        targetSocket.send(JSON.stringify({
            kind: "admin_operation",
            op: op,
            event_id: event_id,
            message: msgContent || "" 
        }));

      } catch (err: any) {
         socket.send(JSON.stringify({ error: err.message }));
      }
      break;
      
    case "admin_handshake": // Re-handle here if needed
       // Assuming it's handled by main switch if called directly
       break;

    default:
      console.warn(`Unknown admin message: ${message.kind}`);
  }
}

function handleClubHandshake(socket: any, context: ConnectionContext, message: any) {
  // Handle Creation Request
  if (message.kind === "request_creation") {
     const { club_name, club_secret, creator_name } = message;
     if (!club_name || !club_secret || !creator_name) {
         socket.send(JSON.stringify({ error: "Missing fields" }));
         return;
     }

     // Check if secret already used (in identity or requests)
     const existing = db.prepare("SELECT club_id FROM club_identity WHERE club_secret = ?").get(club_secret);
     if (existing) {
         socket.send(JSON.stringify({ error: "Club secret already in use" }));
         return;
     }

     const reqId = uuidv4();
     db.prepare("INSERT INTO create_requests (request_id, club_name, club_secret, creator_name) VALUES (?, ?, ?, ?)").run(reqId, club_name, club_secret, creator_name);
     
     console.log(`📝 New Club Request: ${club_name} by ${creator_name}`);
     socket.send(JSON.stringify({ success: true, message: "Request sent to admin" }));

     // Notify Admins
     broadcastToAdmins({ 
        kind: "full_state", 
        events: getAllClubEvents(),
        requests: getAllRequests()
     });
     return;
  }

  // Handle Check Status
  if (message.kind === "check_request_status") {
      const { club_secret } = message;
      if (!club_secret) {
          socket.send(JSON.stringify({ error: "Missing club_secret" }));
          return;
      }
      
      const requests = db.prepare("SELECT * FROM create_requests WHERE club_secret = ?").all(club_secret);
      socket.send(JSON.stringify({ kind: "request_status_response", requests }));
      return;
  }

  const { club_secret, roll_no } = message;

  if (message.kind === "p2p_handshake") {
      console.log("➡️ Processing P2P Handshake...");
       // 1. Authenticate
      if (!club_secret || !roll_no) {
         console.warn("❌ P2P Handshake missing credentials");
         socket.send(JSON.stringify({ error: "Missing credentials" }));
         return;
      }
      
      const auth = authenticateClub(club_secret, roll_no);
      if (!auth.success) {
        console.warn("❌ P2P Auth Failed");
        socket.send(JSON.stringify({ kind: "p2p_handshake_response", success: false, error: "Invalid credentials" }));
        return;
      }
      
      console.log(`✅ P2P Auth Success: ${auth.deviceId} (${auth.clubId})`);
      
      // 2. Set Context
      context.role = "club";
      context.clubId = auth.clubId;
      context.deviceId = auth.deviceId;
      
      // 3. Register Socket
      registerDeviceSocket(auth.deviceId, socket); // Essential for signaling
      
      if (auth.active) {
         setActiveClubSocket(auth.clubId, socket);
      }
      
      // 4. Get Peers
      const peers = getOnlinePeers(auth.clubId, auth.deviceId);
      console.log(`🔎 Found ${peers.length} peers for P2P.`);
      
      // 5. Reply
      const response = JSON.stringify({
           kind: "p2p_handshake_response",
           success: true,
           club_id: auth.clubId,
           device_id: auth.deviceId,
           peers: peers
       });
       socket.send(response);
       console.log("📤 Sent P2P Handshake Response");
       return;
  }
  
  // Standard Handshake
  if (!club_secret || !roll_no) {
    socket.send(JSON.stringify({ error: "Missing club_secret or roll_no" }));
    return;
  }

  const auth = authenticateClub(club_secret, roll_no);
  if (!auth.success) {
    socket.send(JSON.stringify({ error: "Invalid credentials" }));
    return;
  }

  context.role = "club";
  context.clubId = auth.clubId;
  context.deviceId = auth.deviceId;
  
  // Register for P2P routing too!
  registerDeviceSocket(auth.deviceId, socket);

  if (auth.active) {
    setActiveClubSocket(auth.clubId, socket);
    console.log(`🔌 Active device connected: ${auth.deviceId} (Club: ${auth.clubId})`);
    
    // Trigger sync on connection
    performSync(auth.clubId);

  } else {
    console.log(`🔌 Standby device connected: ${auth.deviceId} (Club: ${auth.clubId})`);
  }

  socket.send(JSON.stringify({
    kind: "handshake_response",
    success: true,
    club_id: auth.clubId,
    device_id: auth.deviceId,
    active: auth.active
  }));
  
  // Refresh admin view
  broadcastToAdmins({ 
      kind: "full_state", 
      events: getAllClubEvents(),
      requests: getAllRequests()
  });
}

function handleAdminHandshake(socket: any, context: ConnectionContext, message: any) {
  const { secret } = message;
  // Hardcoded check for demo
  if (secret !== "admin_secret_123") {
    socket.send(JSON.stringify({ error: "Invalid admin secret" }));
    return;
  }

  context.role = "admin";
  addAdminSocket(socket);
  console.log("👮 Admin connected");

  // Send initial state
  const events = getAllClubEvents();
  const requests = getAllRequests(); // Send pending requests too
  const clubs = getAllClubs();
  socket.send(JSON.stringify({ kind: "full_state", events, requests, clubs }));
}

function handleDisconnect(socket: any, context: ConnectionContext) {
  if (context.role === "admin") {
    removeAdminSocket(socket);
    console.log("👮 Admin disconnected");
    return;
  }

  if (context.role === "club" && context.clubId && context.deviceId) {
    const { clubId, deviceId } = context;
    console.log(`❌ Device disconnected: ${deviceId} (Club: ${clubId})`);
    
    setDeviceOffline(deviceId);
    removeActiveClubSocket(clubId);
    
    
    const nextActiveId = promoteNextActiveDevice(clubId);
    if (nextActiveId) {
      console.log(`👉 New active device chosen: ${nextActiveId}`);
    }
    
    // Refresh admin view
    broadcastToAdmins({ kind: "full_state", events: getAllClubEvents() });
  }
}

function handleCalendarHandshake(socket: any, context: ConnectionContext) {
    context.role = "calendar_viewer";
    console.log("📅 Calendar Viewer connected");
    
    const events = getAllClubEvents();
    socket.send(JSON.stringify({ kind: "calendar_data", events }));
}
