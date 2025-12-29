import { PeerConnection } from "./connect-to-peers";

export type OperationType = "EVENT_CREATED" | "EVENT_DELETED" | "EVENT_PUBLISHED";

export interface ClubEventPayload {
    event_id: string;
    name: string;
    timestamp: number;
    venue: string;
    description: string;
}

export interface NetworkOperation {
    op_id: string;
    type: OperationType;
    payload: ClubEventPayload | { event_id: string };
    timestamp: number;
    source_device_id?: string;
}

// Helper to generate a unique ID (Browser compatible)
function generateId(): string {
    return typeof crypto !== 'undefined' && crypto.randomUUID 
        ? crypto.randomUUID() 
        : Math.random().toString(36).substring(2, 15);
}

// --- Operation Creators ---

export function createEventOp(
    name: string, 
    timestamp: number, 
    venue: string, 
    description: string,
    sourceDeviceId: string
): NetworkOperation {
    return {
        op_id: generateId(),
        type: "EVENT_CREATED",
        timestamp: Date.now(),
        source_device_id: sourceDeviceId,
        payload: {
            event_id: generateId(), // Auto-generated
            name,
            timestamp,
            venue,
            description
        } as ClubEventPayload
    };
}

export function deleteEventOp(
    event: ClubEventPayload,
    sourceDeviceId: string
): NetworkOperation {
    return {
        op_id: generateId(),
        type: "EVENT_DELETED",
        timestamp: Date.now(),
        source_device_id: sourceDeviceId,
        payload: event // "Same as created" structure
    };
}

export function publishEventOp(
    eventId: string,
    sourceDeviceId: string
): NetworkOperation {
    return {
        op_id: generateId(),
        type: "EVENT_PUBLISHED",
        timestamp: Date.now(),
        source_device_id: sourceDeviceId,
        payload: { event_id: eventId }
    };
}

// --- Broadcasting ---

export function broadcastOperation(connections: PeerConnection[], operation: NetworkOperation) {
    if (!connections || connections.length === 0) {
        console.warn("⚠️ No peers to broadcast to.");
        return;
    }

    const data = JSON.stringify(operation);
    let sentCount = 0;

    connections.forEach(conn => {
        if (conn.channel.readyState === "open") {
            try {
                conn.channel.send(data);
                sentCount++;
            } catch (e) {
                console.error(`❌ Failed to send val P2P to ${conn.peerId}`, e);
            }
        } else {
             console.warn(`⚠️ Skipping ${conn.peerId} (Channel not open)`);
        }
    });

    console.log(`📡 Broadcasted ${operation.type} to ${sentCount}/${connections.length} peers.`);
}
