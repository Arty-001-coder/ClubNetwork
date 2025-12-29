"use client";

import { useEffect, useRef, useState, useCallback } from "react";

const WS_URL = "ws://localhost:8080";

export type WebSocketMessage =
  | { kind: "handshake"; club_secret: string; roll_no: string }
  | { kind: "request_creation"; club_name: string; club_secret: string; creator_name: string }
  | { kind: "check_request_status"; club_secret: string }
  | { kind: "fetch_data"; request_id: string; club_id: string }
  | { kind: "club_data"; request_id: string; club_id: string; events: unknown[] }
  | { kind: "DATA_CHANGED"; club_id: string }
  | { kind: "admin_handshake"; secret: string }
  | { kind: "full_state"; events: unknown[]; requests?: unknown[]; clubs?: unknown[] }
  | { kind: "operation"; op: string; club_id?: string; event_id?: string; message?: string }
  | { kind: "disconnect" }
  | { kind: "calendar_handshake" }
  | { kind: "p2p_handshake"; club_secret: string; roll_no: string }
  | { kind: "p2p_signal"; target: string; signal: any; sender?: string };

export type ConnectionStatus = "CONNECTING" | "CONNECTED" | "DISCONNECTED" | "ERROR";

export function useSocket() {
  const [status, setStatus] = useState<ConnectionStatus>("DISCONNECTED");
  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Set<(msg: unknown) => void>>(new Set());
  const shouldReconnect = useRef(true);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Use a ref for connect to avoid circular dependency in useCallback
  const connectRef = useRef<() => void>(() => {});

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    setStatus("CONNECTING");
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log("🟢 Connected to CentralServer");
      setStatus("CONNECTED");
    };

    ws.onclose = () => {
      console.log("🔴 Disconnected from CentralServer");
      setStatus("DISCONNECTED");
      wsRef.current = null;
      
      // Trigger reconnection if enabled
      if (shouldReconnect.current) {
         if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
         reconnectTimeoutRef.current = setTimeout(() => {
             connectRef.current(); // Call via ref
         }, 3000);
      }
    };

    ws.onerror = (err) => {
      console.error("WebSocket Error:", err);
      setStatus("ERROR");
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        listenersRef.current.forEach((cb) => cb(msg));
      } catch {
        console.error("Failed to parse message:", event.data);
      }
    };
  }, []);

  // Update ref whenever connect changes
  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);
  
  useEffect(() => {
    shouldReconnect.current = true;
    connect();
    return () => {
      shouldReconnect.current = false;
      if (wsRef.current) {
        if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
        wsRef.current.onclose = null; 
        wsRef.current.close();
      }
    };
  }, [connect]);

  const send = useCallback((msg: WebSocketMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    } else {
      console.warn("⚠️ WebSocket not open, cannot send:", msg);
    }
  }, []);

  const addListener = useCallback((cb: (msg: unknown) => void) => {
    listenersRef.current.add(cb);
    return () => { listenersRef.current.delete(cb); };
  }, []);

  return { status, send, addListener };
}
