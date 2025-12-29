export interface PeerConnection {
    peerId: string;
    connection: RTCPeerConnection;
    channel: RTCDataChannel;
}

// Define internal P2P Message Types for signaling
type HandshakeResponse = {
    kind: "p2p_handshake_response";
    success: boolean;
    error?: string;
    club_id: string;
    device_id: string;
    peers?: string[];
};

// Incoming: Sender is known
type InboundSignalMessage = {
    kind: "p2p_signal";
    sender: string;
    target: string;
    signal: { type: "offer" | "answer"; sdp: string } | { type: "candidate"; candidate: RTCIceCandidateInit };
};

// Outgoing: Sender is implicit (me), but type definition matches generic structure
type OutboundSignalMessage = {
    kind: "p2p_signal";
    sender?: string;
    target: string;
    signal: { type: "offer" | "answer"; sdp: string } | { type: "candidate"; candidate: RTCIceCandidateInit };
};

type P2PHandshakeRequest = {
    kind: "p2p_handshake";
    club_secret: string;
    roll_no: string;
};

// Messages sent BY the client
type P2POutboundMessage = OutboundSignalMessage | P2PHandshakeRequest;

export type WebSocketMessage = HandshakeResponse | InboundSignalMessage;

export type SignalMessage = InboundSignalMessage; // Alias for backward compat in this file

// Configuration for STUN servers (needed for WAN connections)
export const RTC_CONFIG: RTCConfiguration = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:global.stun.twilio.com:3478" }
    ]
};

/**
 * Handle incoming connection request (Answerer side)
 */
export function answerPeerConnection(
    offerMsg: SignalMessage,
    signalingSocket: SignalingSocket
): Promise<PeerConnection> {
    return new Promise((resolve, reject) => {
        const targetPeerId = offerMsg.sender;
        console.log(`📨 Received Offer from ${targetPeerId}. Accepting...`);

        const pc = new RTCPeerConnection(RTC_CONFIG);

        // 1. Handle ICE Candidates
        pc.onicecandidate = (event) => {
            if (event.candidate) {
                signalingSocket.send({
                    kind: "p2p_signal",
                    target: targetPeerId,
                    signal: { type: "candidate", candidate: event.candidate }
                });
            }
        };

        // 2. Wait for Data Channel (Passive)
        pc.ondatachannel = (event) => {
            const channel = event.channel;
            console.log(`✅ Incoming Data Channel established with ${targetPeerId}`);
            resolve({ peerId: targetPeerId, connection: pc, channel });
        };

        // 3. Set Remote (Offer) -> Create Answer -> Set Local
        pc.setRemoteDescription(new RTCSessionDescription(offerMsg.signal as RTCSessionDescriptionInit))
            .then(() => pc.createAnswer())
            .then((answer) => pc.setLocalDescription(answer))
            .then(() => {
                signalingSocket.send({
                    kind: "p2p_signal",
                    target: targetPeerId,
                    signal: { type: "answer", sdp: pc.localDescription?.sdp || "" }
                });
            })
            .catch((err) => {
                console.error("Failed to answer connection", err);
                reject(err);
            });

        // 4. Listen for ICE Candidates from this peer
        // Note: This listener persists. In a full app, manage cleanup on disconnect.
        signalingSocket.addListener((msg: unknown) => {
             const sMsg = msg as SignalMessage;
             if (sMsg.kind === "p2p_signal" && sMsg.sender === targetPeerId) {
                 if (sMsg.signal.type === "candidate" && pc.remoteDescription) {
                     pc.addIceCandidate(new RTCIceCandidate(sMsg.signal.candidate))
                        .catch(e => console.error("Error adding Ice Candidate", e));
                 }
             }
        });
    });
}

// Interface for the signaling socket to avoid 'any'
export interface SignalingSocket {
    send: (data: P2POutboundMessage) => void;
    addListener: (cb: (msg: unknown) => void) => () => void;
}

/**
 * Main function to trigger the P2P connection flow.
 * Note: This function assumes access to a distinct Signaling Mechanism (WebSocket).
 * 
 * @param clubSecret - The secret provided by the user
 * @param rollNo - The user's roll number
 * @param signalingSocket - Use the existing WebSocket for signaling
 */
export async function connectToClubNetwork(
    clubSecret: string, 
    rollNo: string,
    signalingSocket: SignalingSocket
): Promise<PeerConnection[]> {
    
    return new Promise((resolve, reject) => {
        console.log("🚀 Starting P2P Discovery for Secret: ******");

        // 1. Send Handshake to Server to get Club ID and find Peers
        // The server validates secret/rollNo and returns club_id + list of online peers
        signalingSocket.send({
            kind: "p2p_handshake",
            club_secret: clubSecret,
            roll_no: rollNo
        });

        // 2. Listen for response
        const removeListener = signalingSocket.addListener(async (msg: unknown) => {
            const handshakeMsg = msg as HandshakeResponse;
            if (handshakeMsg.kind === "p2p_handshake_response") {
                if (!handshakeMsg.success) {
                    removeListener();
                    reject(new Error(handshakeMsg.error || "Auth Failed"));
                    return;
                }

                const clubId = handshakeMsg.club_id;
                const peers = handshakeMsg.peers || []; // List of online device IDs in this club
                const myDeviceId = handshakeMsg.device_id;

                console.log(`✅ Authenticated. Club ID: ${clubId}. Found ${peers.length} peers.`);

                if (peers.length === 0) {
                    console.log("⚠️ No other peers online. Waiting for connections...");
                    // In a real implementation, we would stay listening for incoming offers.
                    // For this script, we resolve with null indicating "Ready but no peer connected yet"
                    // Ideally we should keep listening, but for this simpler script logic we just return empty list
                    resolve([]); 
                    return;
                }

                // 3. Connect to ALL available peers (Full Mesh)
                console.log(`🔗 Initiating Full Mesh Connections to ${peers.length} peers...`);

                const connections: PeerConnection[] = [];
                const connectionPromises = peers.map(async (targetPeerId: string) => {
                    if (targetPeerId === myDeviceId) return; // Don't connect to self

                    console.log(`⚡️ Connecting to Peer: ${targetPeerId}`);

                    try {
                        const pc = new RTCPeerConnection(RTC_CONFIG);
                        
                        // Create Data Channel
                        const channel = pc.createDataChannel("club-operations");
                        channel.onopen = () => console.log(`✅ Data Channel OPEN with ${targetPeerId}`);
                        channel.onmessage = (e) => console.log(`📩 Message from ${targetPeerId}:`, e.data);

                        // Create Offer
                        const offer = await pc.createOffer();
                        await pc.setLocalDescription(offer);

                        // Send Offer via Signal
                        signalingSocket.send({
                            kind: "p2p_signal",
                            target: targetPeerId,
                            signal: { type: "offer", sdp: offer.sdp || "" }
                        });

                        // Handle ICE Candidates
                        pc.onicecandidate = (event) => {
                            if (event.candidate) {
                                signalingSocket.send({
                                    kind: "p2p_signal",
                                    target: targetPeerId,
                                    signal: { type: "candidate", candidate: event.candidate }
                                });
                            }
                        };
                        
                        connections.push({ peerId: targetPeerId, connection: pc, channel });

                    } catch (e) {
                         console.error(`❌ Failed to connect to ${targetPeerId}`, e);
                    }
                });
                
                 // Start listening for answers/ice from ANY peer
                 // eslint-disable-next-line @typescript-eslint/no-unused-vars
                 const _signalListener = signalingSocket.addListener(async (sigMsg: unknown) => {
                     const p2pMsg = sigMsg as SignalMessage;
                     if (p2pMsg.kind === "p2p_signal") {
                         const targetPC = connections.find(c => c.peerId === p2pMsg.sender)?.connection;
                         if (targetPC) {
                             if (p2pMsg.signal.type === "answer") {
                                 await targetPC.setRemoteDescription(new RTCSessionDescription(p2pMsg.signal));
                             } else if (p2pMsg.signal.type === "candidate") {
                                 await targetPC.addIceCandidate(new RTCIceCandidate(p2pMsg.signal.candidate));
                             }
                         }
                     }
                });

                await Promise.all(connectionPromises);
                resolve(connections);
            }
        });
    });
}
