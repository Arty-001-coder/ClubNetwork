export interface PeerConnection {
    peerId: string;
    connection: RTCPeerConnection;
    channel: RTCDataChannel;
}

// Configuration for STUN servers (needed for WAN connections)
/**
 * P2P Config
 */
const RTC_CONFIG: RTCConfiguration = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:global.stun.twilio.com:3478" }
    ]
};

export interface PeerConnection {
    peerId: string;
    connection: RTCPeerConnection;
    channel: RTCDataChannel;
}

/**
 * Manages the P2P Mesh Network.
 * Returns a cleanup function.
 */
export function connectToClubNetwork(
    clubSecret: string, 
    rollNo: string,
    signalingSocket: { send: (data: any) => void; addListener: (cb: (msg: any) => void) => () => void },
    onPeersUpdate: (count: number) => void
): () => void {
    
    console.log("🚀 Starting P2P Mesh Manager...");
    let connections: PeerConnection[] = [];
    let myDeviceId: string | null = null;
    let removeSignalListener: (() => void) | null = null;
    let removeHandshakeListener: (() => void) | null = null;

    // Helper to add connection and notify
    const addConnection = (pc: PeerConnection) => {
        if (connections.find(c => c.peerId === pc.peerId)) return; // Already connected
        connections.push(pc);
        onPeersUpdate(connections.length);

        pc.connection.onconnectionstatechange = () => {
            if (pc.connection.connectionState === 'disconnected' || pc.connection.connectionState === 'closed') {
                removeConnection(pc.peerId);
            }
        };
    };

    const removeConnection = (peerId: string) => {
        connections = connections.filter(c => c.peerId !== peerId);
        onPeersUpdate(connections.length);
    };

    // 1. Handshake to get ID and initial peers
    signalingSocket.send({
        kind: "p2p_handshake",
        club_secret: clubSecret,
        roll_no: rollNo
    });

    // 2. Persistent Signal Listener (For Answers & Incoming Offers)
    removeSignalListener = signalingSocket.addListener(async (msg: any) => {
        if (msg.kind === "p2p_signal") {
             const { sender, signal } = msg;
             if (!sender) return;

             // CASE A: EXISTING CONNECTION (Answer/Candidate)
             const existing = connections.find(c => c.peerId === sender);
             if (existing) {
                 if (signal.type === "answer") {
                     await existing.connection.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                 } else if (signal.type === "candidate") {
                     await existing.connection.addIceCandidate(new RTCIceCandidate(signal.candidate));
                 }
                 return;
             }

             // CASE B: INCOMING OFFER (New Peer joining)
             if (signal.type === "offer") {
                 console.log(`⚡️ Incoming P2P Offer from ${sender}`);
                 try {
                     const pc = new RTCPeerConnection(RTC_CONFIG);
                     
                     pc.ondatachannel = (e) => {
                         const channel = e.channel;
                         channel.onopen = () => console.log(`✅ Data Channel OPEN with ${sender} (Incoming)`);
                         channel.onmessage = (evt) => console.log(`📩 Message from ${sender}:`, evt.data);
                         addConnection({ peerId: sender, connection: pc, channel });
                     };

                     pc.onicecandidate = (event) => {
                        if (event.candidate) {
                            signalingSocket.send({
                                kind: "p2p_signal",
                                target: sender,
                                signal: { type: "candidate", candidate: event.candidate }
                            });
                        }
                    };

                     await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                     const answer = await pc.createAnswer();
                     await pc.setLocalDescription(answer);

                     signalingSocket.send({
                        kind: "p2p_signal",
                        target: sender,
                        signal: { type: "answer", sdp: answer }
                    });

                 } catch (e) {
                     console.error(`❌ Failed to accept offer from ${sender}`, e);
                 }
             }
        }
    });

    // 3. Handshake Response Listener (Initial Discovery)
    removeHandshakeListener = signalingSocket.addListener(async (msg: any) => {
        if (msg.kind === "p2p_handshake_response") {
            if (!msg.success) {
                console.error("P2P Handshake Failed:", msg.error);
                return;
            }

            myDeviceId = msg.device_id;
            const peers = msg.peers || [];

            console.log(`✅ P2P Auth Success. Found ${peers.length} peers.`);

            // Connect to all existing peers
            peers.forEach(async (targetPeerId: string) => {
                if (targetPeerId === myDeviceId) return;
                
                console.log(`⚡️ Connecting to Peer: ${targetPeerId}`);
                try {
                    const pc = new RTCPeerConnection(RTC_CONFIG);
                    const channel = pc.createDataChannel("club-operations");
                    channel.onopen = () => console.log(`✅ Data Channel OPEN with ${targetPeerId} (Outgoing)`);
                    
                    addConnection({ peerId: targetPeerId, connection: pc, channel }); // Add immediately, cleanup if fails

                    const offer = await pc.createOffer();
                    await pc.setLocalDescription(offer);

                    signalingSocket.send({
                        kind: "p2p_signal",
                        target: targetPeerId,
                        signal: { type: "offer", sdp: offer }
                    });

                    pc.onicecandidate = (event) => {
                        if (event.candidate) {
                            signalingSocket.send({
                                kind: "p2p_signal",
                                target: targetPeerId,
                                signal: { type: "candidate", candidate: event.candidate }
                            });
                        }
                    };
                } catch (e) {
                    console.error(`Fail to connect ${targetPeerId}`, e);
                }
            });
        }
    });

    // Cleanup function
    return () => {
        console.log("🛑 Stopping P2P Manager...");
        if (removeSignalListener) removeSignalListener();
        if (removeHandshakeListener) removeHandshakeListener();
        connections.forEach(c => c.connection.close());
    };
}
