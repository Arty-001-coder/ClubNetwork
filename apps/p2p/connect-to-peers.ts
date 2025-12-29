export interface PeerConnection {
    peerId: string;
    connection: RTCPeerConnection;
    channel: RTCDataChannel;
}

// Configuration for STUN servers (needed for WAN connections)
const RTC_CONFIG: RTCConfiguration = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:global.stun.twilio.com:3478" }
    ]
};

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
    signalingSocket: { send: (data: any) => void; addListener: (cb: (msg: any) => void) => () => void }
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
        const removeListener = signalingSocket.addListener(async (msg: any) => {
            if (msg.kind === "p2p_handshake_response") {
                if (!msg.success) {
                    removeListener();
                    reject(new Error(msg.error || "Auth Failed"));
                    return;
                }

                const clubId = msg.club_id;
                const peers = msg.peers || []; // List of online device IDs in this club
                const myDeviceId = msg.device_id;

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
                            signal: { type: "offer", sdp: offer }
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
                 const signalListener = signalingSocket.addListener(async (sigMsg: any) => {
                     if (sigMsg.kind === "p2p_signal") {
                         const targetPC = connections.find(c => c.peerId === sigMsg.sender)?.connection;
                         if (targetPC) {
                             if (sigMsg.signal.type === "answer") {
                                 await targetPC.setRemoteDescription(new RTCSessionDescription(sigMsg.signal.sdp));
                             } else if (sigMsg.signal.type === "candidate") {
                                 await targetPC.addIceCandidate(new RTCIceCandidate(sigMsg.signal.candidate));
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
