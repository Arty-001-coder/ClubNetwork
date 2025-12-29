import WebSocket from "ws";
import { v4 as uuidv4 } from "uuid";

const SERVER_URL = "ws://localhost:8080";
const CLUB_SECRET = "test_club_secret_" + uuidv4(); // Unique secret for isolation
const ROLL_A = "101";
const ROLL_B = "102";

// Helper to create a promise-based socket client
function createClient(name: string) {
    const ws = new WebSocket(SERVER_URL);
    const messages: any[] = [];
    
    ws.on("open", () => console.log(`${name} connected`));
    ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        // console.log(`${name} recv:`, msg.kind);
        messages.push(msg);
    });

    return {
        ws,
        send: (data: any) => ws.send(JSON.stringify(data)),
        waitFor: async (kind: string, timeout = 2000) => {
            const start = Date.now();
            while (Date.now() - start < timeout) {
                const found = messages.find(m => m.kind === kind);
                if (found) return found;
                await new Promise(r => setTimeout(r, 100));
            }
            throw new Error(`${name} timed out waiting for ${kind}`);
        },
        clearMessages: () => { messages.length = 0; }, // Clear buffer
        close: () => ws.close()
    };
}

async function runTest() {
    console.log("🧪 Starting Server-Side P2P Verification...");

    // 1. Setup Request (Need a valid club first)
    // We'll rush a creation request to get a valid club context
    const setupWs = new WebSocket(SERVER_URL);
    await new Promise(r => setupWs.on("open", r));
    setupWs.send(JSON.stringify({
        kind: "request_creation",
        club_name: "P2P Test Club",
        club_secret: CLUB_SECRET,
        creator_name: "Tester"
    }));
    
    // Admin needs to approve... simulating admin might be complex.
    // Instead, let's just insert directly or rely on existing Auth?
    // Actually, `authenticateClub` checks `club_secret` against `club_identity`.
    // We need the club to exist in DB.
    // Let's manually connect as Admin and approve it? Or assume a club exists?
    // The previous sessions suggest we can create clubs.
    // Let's try to piggyback on an existing club if possible, or just insert via Admin socket.
    
    // Easier: Connect an Admin client to approve the request
    const admin = createClient("Admin");
    await new Promise(r => admin.ws.on("open", r));
    admin.send({ kind: "admin_handshake", secret: "admin_secret_123" });
    await admin.waitFor("full_state");
    
    // Find the request we just made (it might take a ms to process)
    await new Promise(r => setTimeout(r, 500)); 
    // Actually, the server broadcasts full_state on request creation.
    // We can just send APPROVE_CLUB blindly if we knew the ID, but we don't know the request ID easily without parsing.
    
    // Let's use a known existing secret if the user has one? No.
    // Let's use the DB directly? I can't access DB file easily from here without `better-sqlite3` which is in the project.
    // Wait, this script IS in the project. I can import `db`.
    
    // Actually, let's just assume the "Admin Approve" flow works and do it via socket.
    // Trigger creation again
    setupWs.send(JSON.stringify({
        kind: "request_creation",
        club_name: "P2P Test Club",
        club_secret: CLUB_SECRET,
        creator_name: "Tester"
    }));
    
    const adminState = await admin.waitFor("full_state");
    // console.log("Admin State Requests:", adminState.requests);
    const myRequest = adminState.requests?.find((r: any) => r.club_secret === CLUB_SECRET);
    
    if (!myRequest) {
        console.error("❌ Failed to initiate club creation request.");
        process.exit(1);
    }
    
    console.log("📝 Approving Club Request...");
    admin.send({
        kind: "operation",
        op: "APPROVE_CLUB",
        club_id: myRequest.request_id // API uses club_id field for request_id in approval
    });
    
    await new Promise(r => setTimeout(r, 500)); // Wait for DB write
    
    // --- START P2P TEST ---
    
    const clientA = createClient("Client A");
    const clientB = createClient("Client B");
    
    await new Promise(r => setTimeout(r, 500));

    // A. Handshake Client A
    console.log("🤝 Client A Handshake...");
    clientA.send({ kind: "p2p_handshake", club_secret: CLUB_SECRET, roll_no: ROLL_A });
    const resA = await clientA.waitFor("p2p_handshake_response");
    
    if (!resA.success) {
        console.error("❌ Client A Handshake Failed:", resA.error);
        process.exit(1);
    }
    console.log(`✅ Client A Authenticated (Device: ${resA.device_id}, Peers: ${resA.peers.length})`);

    // B. Handshake Client B
    console.log("🤝 Client B Handshake...");
    clientB.send({ kind: "p2p_handshake", club_secret: CLUB_SECRET, roll_no: ROLL_B });
    const resB = await clientB.waitFor("p2p_handshake_response");
    
    if (!resB.success) {
        console.error("❌ Client B Handshake Failed:", resB.error);
        process.exit(1);
    }
    // Client B should see Client A
    if (!resB.peers.includes(resA.device_id)) {
        console.error("❌ Client B did not see Client A in peer list!");
        console.log("Peers found:", resB.peers);
        process.exit(1);
    }
    console.log(`✅ Client B Authenticated (Device: ${resB.device_id}, Peers: ${resB.peers.length}) - Saw Client A correctly.`);

    // C. Signal Forwarding (A -> B)
    console.log("📡 Testing Signal Forwarding (A -> B)...");
    const mockSignal = { type: "offer", sdp: "mock-sdp-content" };
    clientA.send({
        kind: "p2p_signal",
        target: resB.device_id,
        signal: mockSignal
    });
    
    const signalMsg = await clientB.waitFor("p2p_signal");
    
    if (signalMsg.sender !== resA.device_id || signalMsg.signal.sdp !== mockSignal.sdp) {
         console.error("❌ Signal content mismatch or wrong sender.");
         console.log("Received:", signalMsg);
         process.exit(1);
    }
    
    console.log("✅ Client B received correct signal from Client A.");
    console.log("🎉 P2P SERVER VERIFICATION PASSED!");
    
    clientA.close();
    clientB.close();
    admin.close();
    setupWs.close();
    process.exit(0);
}

runTest().catch(e => {
    console.error("Test Failed:", e);
    process.exit(1);
});
