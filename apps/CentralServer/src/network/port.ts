// src/network/port.ts
import http from "http";
import fs from "fs";
import path from "path";
import { WebSocketServer, WebSocket } from "ws";
import { routeMessage } from "./router";

export type ConnectionContext = {
  role: "admin" | "club" | "calendar_viewer" | null;
  clubId: string | null;
  deviceId: string | null;
};

// --- Socket Management ---
const activeClubSockets = new Map<string, WebSocket>();
const deviceSockets = new Map<string, WebSocket>(); // Track ALL devices by ID
const adminSockets = new Set<WebSocket>();

export function setActiveClubSocket(clubId: string, socket: WebSocket) {
  activeClubSockets.set(clubId, socket);
}

export function registerDeviceSocket(deviceId: string, socket: WebSocket) {
    deviceSockets.set(deviceId, socket);
}

export function removeDeviceSocket(deviceId: string) {
    deviceSockets.delete(deviceId);
}

export function getDeviceSocket(deviceId: string): WebSocket | undefined {
    return deviceSockets.get(deviceId);
}

export function getActiveClubSocket(clubId: string): WebSocket | undefined {
  return activeClubSockets.get(clubId);
}

export function removeActiveClubSocket(clubId: string) {
  activeClubSockets.delete(clubId);
}

export function addAdminSocket(socket: WebSocket) {
  adminSockets.add(socket);
}

export function removeAdminSocket(socket: WebSocket) {
  adminSockets.delete(socket);
}

export function broadcastToAdmins(message: any) {
  const payload = JSON.stringify(message);
  for (const socket of adminSockets) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(payload);
    }
  }
}
// --------------------------------

const PORT = 8080;

export function startServer() {
  const server = http.createServer((req, res) => {
    // Serve static files from public/
    const publicDir = path.join(__dirname, "../../public");
    
    let filePath = path.join(publicDir, req.url === "/" ? "index.html" : req.url!);
    
    // Basic security check to prevent directory traversal
    if (!filePath.startsWith(publicDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    fs.readFile(filePath, (err, content) => {
      if (err) {
        if (err.code === "ENOENT") {
           res.writeHead(404);
           res.end("Not Found");
        } else {
           res.writeHead(500);
           res.end("Server Error");
        }
      } else {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(content);
      }
    });
  });

  const wss = new WebSocketServer({ server });

  console.log(`🚀 Server listening on port ${PORT} (HTTP + WS)`);

  wss.on("connection", (socket: WebSocket) => {
    // Initial context is empty/unauthenticated
    const context: ConnectionContext = {
      role: null,
      clubId: null,
      deviceId: null,
    };

    socket.on("message", (raw) => {
      try {
        const message = JSON.parse(raw.toString());
        routeMessage({ socket, context, message });
      } catch (err) {
        socket.send(JSON.stringify({ error: "Invalid JSON payload" }));
      }
    });

    socket.on("close", () => {
      routeMessage({ socket, context, message: { kind: "disconnect" } });
    });

    socket.on("error", (err) => {
      console.error("WebSocket error:", err);
    });
  });

  server.listen(PORT);
}
