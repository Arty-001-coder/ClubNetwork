"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useSocket } from "@/hooks/useSocket";
import { 
    Terminal, 
    UploadCloud, 
    Trash2, 
    LogOut,
    Calendar,
    MapPin,
    FileText,
    CheckCircle2,
    AlertCircle,
    Loader2,
    Network
} from "lucide-react";
import clsx from "clsx";
import Link from "next/link";
import { connectToClubNetwork, PeerConnection, answerPeerConnection, SignalMessage } from "@/utils/p2p/connect-to-peers";
import { 
    broadcastOperation, 
    createEventOp, 
    deleteEventOp, 
    publishEventOp,
    NetworkOperation,
    ClubEventPayload
} from "@/utils/p2p/broadcast";

type Tab = "join" | "create" | "check";

interface LocalEvent {
  event_id: string;
  event_name: string;
  event_timestamp: number;
  event_venue: string;
  event_description: string;
  synced: boolean;
}

type ClubRequest = {
  request_id: string;
  club_name: string;
  club_secret: string;
  creator_name: string;
  status: string;
};

type HandshakeResponse = {
  kind: "handshake_response";
  success: boolean;
  club_id?: string;
  device_id?: string;
  active?: boolean;
  error?: string;
};

type RequestStatusResponse = {
  kind: "request_status_response";
  requests: ClubRequest[];
};

type FetchDataMessage = {
  kind: "fetch_data";
  request_id: string;
  club_id: string;
};

type WebSocketMessage = 
  | HandshakeResponse
  | RequestStatusResponse
  | FetchDataMessage
  | { kind: string; error?: string; message?: string };

const STORAGE_KEY_PREFIX = "club_network_data_";

export default function ClubPage() {
  const { send, addListener } = useSocket();
  const [activeTab, setActiveTab] = useState<Tab>("join");
  
  //  // State
  const [clubId, setClubId] = useState<string | null>(null);
  const clubIdRef = useRef<string | null>(null); // Ref for immediate access in listeners
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [isActiveDevice, setIsActiveDevice] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false); // New loading state
  const [authStatus, setAuthStatus] = useState<{ type: "success" | "error" | "loading" | null; msg: string }>({ type: null, msg: "" });
  
  // Data State
  const [localEvents, setLocalEvents] = useState<LocalEvent[]>(() => {
    // Lazy initialization: will be updated when clubId changes
    return [];
  });
  const localEventsRef = useRef<LocalEvent[]>([]); // Ref for immediate access

  // Update refs
  useEffect(() => {
    clubIdRef.current = clubId;
  }, [clubId]);

  useEffect(() => {
    localEventsRef.current = localEvents;
  }, [localEvents]);

  const [syncStatus, setSyncStatus] = useState<"IDLE" | "UPLOADING" | "SYNCED" | "UNSYNCED">("IDLE");

  // Inputs
  const [joinForm, setJoinForm] = useState({ secret: "", rollNo: "" });
  const [createForm, setCreateForm] = useState({ name: "", secret: "", creator: "" });
  const [checkSecret, setCheckSecret] = useState("");
  const [checkResults, setCheckResults] = useState<ClubRequest[] | null>(null);
  
  // Event Form
  const [newEvent, setNewEvent] = useState({ name: "", date: "", venue: "", desc: "" });
  
  // P2P State
  const [p2pConnections, setP2pConnections] = useState<PeerConnection[]>([]);
  const p2pConnectionsRef = useRef<PeerConnection[]>([]);

  const [isP2PConnected, setIsP2PConnected] = useState(false);

  useEffect(() => {
    p2pConnectionsRef.current = p2pConnections;
  }, [p2pConnections]);

  // --- Logic ---

  // Save to LocalStorage
  const saveEvents = useCallback((events: LocalEvent[]) => {
    if (!clubId) return;
    localStorage.setItem(STORAGE_KEY_PREFIX + clubId, JSON.stringify(events));
    setLocalEvents(events);
    
    const hasUnsynced = events.some(e => !e.synced);
    setSyncStatus(hasUnsynced ? "UNSYNCED" : "IDLE");
  }, [clubId]);

  // Handle incoming P2P operations
  const handleP2POperation = useCallback((op: NetworkOperation) => {
      console.log("📨 Received P2P Op:", op.type);
      
      const currentEvents = localEventsRef.current;
      
      if (op.type === "EVENT_CREATED") {
          const payload = op.payload as ClubEventPayload;
          // Check duplicate
          if (currentEvents.some(e => e.event_id === payload.event_id)) return;
          
          const newEvt: LocalEvent = {
              event_id: payload.event_id,
              event_name: payload.name,
              event_timestamp: payload.timestamp,
              event_venue: payload.venue,
              event_description: payload.description,
              synced: false // Initially false until pushed? Or should we trust peer? 
              // Usually peer drafts are drafts.
          };
          saveEvents([...currentEvents, newEvt]);
      } 
      else if (op.type === "EVENT_DELETED") {
          const payload = op.payload as ClubEventPayload;
          const filtered = currentEvents.filter(e => e.event_id !== payload.event_id);
          saveEvents(filtered);
      }
      else if (op.type === "EVENT_PUBLISHED") {
          const payload = op.payload as { event_id: string };
          const updated = currentEvents.map(e => e.event_id === payload.event_id ? { ...e, synced: true } : e);
          saveEvents(updated);
      }
  }, [saveEvents]);

  // Initial P2P Connection Trigger
  useEffect(() => {
      if (clubId && deviceId && !isP2PConnected && joinForm.secret) {
          // Trigger P2P
          console.log("🚀 Triggering P2P Connection...");
          // We need access to socket methods.
          // Note: connectToClubNetwork is async and might take time.
          
          connectToClubNetwork(joinForm.secret, joinForm.rollNo, { send, addListener })
            .then(connections => {
                console.log(`✅ P2P Setup Complete. Connected to ${connections.length} peers.`);
                setP2pConnections(connections);
                setIsP2PConnected(true);
                
                // Attach Listeners
                connections.forEach(conn => {
                    conn.channel.onmessage = (event) => {
                        try {
                            const op = JSON.parse(event.data);
                            handleP2POperation(op);
                        } catch (e) {
                            console.error("Failed to parse P2P msg", e);
                        }
                    };
                });
            })
            .catch(err => {
                console.error("❌ P2P Connection Failed:", err);
            });
      }
  }, [clubId, deviceId, isP2PConnected, joinForm.secret, joinForm.rollNo, send, addListener, handleP2POperation]);


  // Refs for stable access in listener
  const activeTabRef = useRef<Tab>(activeTab);
  
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Handle Messages
  useEffect(() => {
    // Determine the listener once. It uses refs to access latest state without re-binding.
    const removeListener = addListener((msg: unknown) => {
      if (typeof msg !== "object" || msg === null) return;
      
      const message = msg as WebSocketMessage;
      // Handshake
      if (message.kind === "handshake_response") {
        setIsAuthenticating(false); 
        const handshakeMsg = message as HandshakeResponse;
        if (handshakeMsg.success) {
          const newClubId = handshakeMsg.club_id || null;
          setClubId(newClubId);
          clubIdRef.current = newClubId; 

          setDeviceId(handshakeMsg.device_id || null);
          setIsActiveDevice(handshakeMsg.active || false);
          setAuthStatus({ type: "success", msg: `Connected! Device ID: ${handshakeMsg.device_id}` });

          if (newClubId) {
            const stored = localStorage.getItem(STORAGE_KEY_PREFIX + newClubId);
            if (stored) {
              try {
                const parsed = JSON.parse(stored);
                if (Array.isArray(parsed)) {
                    setLocalEvents(parsed);
                    localEventsRef.current = parsed;
                }
                else {
                    setLocalEvents([]);
                    localEventsRef.current = [];
                }
              } catch (e) {
                console.error("Failed to parse local events", e);
                setLocalEvents([]);
                localEventsRef.current = [];
              }
            } else {
              setLocalEvents([]);
              localEventsRef.current = [];
            }
          }
        } else {
          setAuthStatus({ type: "error", msg: handshakeMsg.error || "Connection failed" });
        }
      } 
      
      // Errors or Info
      else if ("error" in message && message.error) {
        setIsAuthenticating(false); 
        setAuthStatus({ type: "error", msg: message.error });
      } else if ("message" in message && message.message && activeTabRef.current === "create") {
         setAuthStatus({ type: "success", msg: message.message });
      }

      // Check Status
      else if (message.kind === "request_status_response") {
        const statusMsg = message as RequestStatusResponse;
        setCheckResults(statusMsg.requests);
      }

      // Sync Request
      else if (message.kind === "fetch_data") {
        const fetchMsg = message as FetchDataMessage;
        
        const currentClubId = clubIdRef.current;
        if (!currentClubId || fetchMsg.club_id !== currentClubId) return;
        
        setSyncStatus("UPLOADING");
        
        setTimeout(() => {
           const currentEvents = localEventsRef.current;
           const payloadEvents = currentEvents.filter(e => e.synced);
           
           if (payloadEvents.length > 0) {
              setSyncStatus("SYNCED");
              send({
                kind: "club_data",
                request_id: fetchMsg.request_id,
                club_id: currentClubId,
                events: payloadEvents
              });
           } else {
              setSyncStatus("IDLE");
              send({
                kind: "club_data",
                request_id: fetchMsg.request_id,
                club_id: currentClubId,
                events: []
              });
           }
        }, 500);

      }

      // P2P Signal (Incoming Offer)
      else if (message.kind === "p2p_signal") {
          // Cast to unknown first -> then SignalMessage to avoid 'any'
          const signalMsg = message as unknown as SignalMessage;
          if (signalMsg.signal && signalMsg.signal.type === "offer") {
             // Avoid duplicate connections?
             // simplistic check: 
             if (p2pConnectionsRef.current.some(c => c.peerId === signalMsg.sender)) {
                 console.warn("Already connected to", signalMsg.sender);
                 return;
             }
             
             answerPeerConnection(signalMsg, { send, addListener })
               .then(conn => {
                   console.log("✅ Accepted Incoming P2P Connection from", conn.peerId);
                   setP2pConnections(prev => [...prev, conn]);
                   
                   // Attach Listener for Data
                   conn.channel.onmessage = (e) => {
                        try {
                            const op = JSON.parse(e.data);
                            handleP2POperation(op);
                        } catch (e) {
                            console.error("Failed to parse P2P msg", e);
                        }
                   };
               })
               .catch(err => console.error("Failed to accept P2P connection", err));
          }
      }
    });

    return removeListener;
  }, [addListener, send, handleP2POperation]); // Dependencies minimized to ensure stability

  // --- Handlers ---

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinForm.secret || !joinForm.rollNo) {
        setAuthStatus({ type: "error", msg: "Please fill all fields" });
        return;
    }
    setIsAuthenticating(true); // Start loading
    setAuthStatus({ type: "loading", msg: "Verifying credentials..." });
    
    send({
      kind: "handshake",
      club_secret: joinForm.secret,
      roll_no: joinForm.rollNo
    });
  };

  const handleCreate = () => {
    if (!createForm.name || !createForm.secret || !createForm.creator) {
      setAuthStatus({ type: "error", msg: "Please fill all fields" });
      return;
    }
    setAuthStatus({ type: "loading", msg: "Sending request..." });
    send({ 
      kind: "request_creation", 
      club_name: createForm.name, 
      club_secret: createForm.secret, 
      creator_name: createForm.creator 
    });
  };

  const handleCheck = () => {
    if (!checkSecret) return;
    setCheckResults(null);
    send({ kind: "check_request_status", club_secret: checkSecret });
  };

  const handleAddEvent = () => {
    if (!newEvent.name || !newEvent.date || !newEvent.venue) return;
    
    // Create P2P Operation first to generate ID
    const op = createEventOp(
        newEvent.name,
        new Date(newEvent.date).getTime(),
        newEvent.venue,
        newEvent.desc,
        deviceId || "unknown"
    );
    const payload = op.payload as ClubEventPayload;

    const evt: LocalEvent = {
        event_id: payload.event_id,
        event_name: payload.name,
        event_timestamp: payload.timestamp,
        event_venue: payload.venue,
        event_description: payload.description,
        synced: false
    };

    saveEvents([...localEvents, evt]);
    
    // Broadcast
    if (isP2PConnected) {
        broadcastOperation(p2pConnections, op);
    }

    setNewEvent({ name: "", date: "", venue: "", desc: "" });
  };

  const handleDeleteEvent = (id: string) => {
    if (!confirm("Delete this event?")) return;
    
    const target = localEvents.find(e => e.event_id === id);
    const filtered = localEvents.filter(e => e.event_id !== id);
    saveEvents(filtered);
    
    if (clubId) send({ kind: "DATA_CHANGED", club_id: clubId });
    
    // Broadcast
    if (isP2PConnected && target) {
        // Construct payload manually since ID is all we need usually but deletion op takes payload
        const op = deleteEventOp({
            event_id: target.event_id,
            name: target.event_name,
            timestamp: target.event_timestamp,
            venue: target.event_venue,
            description: target.event_description
        }, deviceId || "unknown");
        broadcastOperation(p2pConnections, op);
    }
  };

  const handlePush = () => {
    if (!clubId) return;
    const allSynced = localEvents.map(e => ({ ...e, synced: true }));
    saveEvents(allSynced);
    
    // Broadcast Publish Op for each? Efficiently?
    // Ideally we'd have BULK_PUBLISH but for now let's just loop or skip
    // Since this is network sync, peers should also mark as synced?
    // P2P "PUBLISHED" op is useful to tell peers "Hey I pushed this".
    
    if (isP2PConnected) {
        localEvents.filter(e => !e.synced).forEach(e => {
            const op = publishEventOp(e.event_id, deviceId || "unknown");
            broadcastOperation(p2pConnections, op);
        });
    }

    send({ kind: "DATA_CHANGED", club_id: clubId });
  };

  const handlePushEvent = (id: string) => {
    if (!clubId) return;
    const updated = localEvents.map(e => e.event_id === id ? { ...e, synced: true } : e);
    saveEvents(updated);
    
    if (isP2PConnected) {
        const op = publishEventOp(id, deviceId || "unknown");
        broadcastOperation(p2pConnections, op);
    }

    send({ kind: "DATA_CHANGED", club_id: clubId });
  };

  const disconnect = () => {
      window.location.reload(); 
  };

  // --- Render ---

  if (clubId) {
    // --- Terminal View ---
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-5xl bg-slate-900 rounded-xl shadow-2xl border border-slate-800 overflow-hidden transition-all duration-300">
          
          {/* Header */}
          <div className="flex justify-between items-center p-4 border-b border-slate-800 bg-slate-900/50 backdrop-blur">
            <div className="flex items-center gap-3">
               <div className="p-2 bg-indigo-500/10 rounded-lg">
                 <Terminal className="text-indigo-400" size={24} />
               </div>
               <div>
                 <h1 className="text-lg font-bold text-white">Club Terminal</h1>
                 <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-slate-400" title="Device ID">DEV: {deviceId?.substring(0, 8)}...</span>
                    <span className="text-slate-600">|</span>
                    <span className="text-slate-400">ID: {clubId}</span>
                    <span className="text-slate-600">|</span>
                    <span className={clsx("font-bold", isActiveDevice ? "text-green-400" : "text-amber-400")}>
                        {isActiveDevice ? "ACTIVE" : "STANDBY"}
                    </span>
                    <span className="text-slate-600">|</span>
                    <span className={clsx("font-bold flex items-center gap-1", isP2PConnected ? "text-cyan-400" : "text-slate-500")}>
                         <Network size={12}/> {isP2PConnected ? `P2P (${p2pConnections.length})` : "P2P OFF"}
                    </span>
                 </div>
               </div>
            </div>
            <div className="flex items-center gap-2">
                <Link 
                  href="/club/calender"
                  className="px-4 py-2 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 rounded-lg text-sm font-medium transition flex items-center gap-2"
                >
                  <Calendar size={16}/> Check Calender
                </Link>
                <button 
                  onClick={disconnect}
                  className="px-4 py-2 bg-red-500/10 text-red-400 hover:bg-red-500/20 rounded-lg text-sm font-medium transition flex items-center gap-2"
                >
                  <LogOut size={16}/> Disconnect
                </button>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-8">
             
             {/* Left: Create Event */}
             <div className="space-y-4">
               <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Create New Event</h2>
               <div className="bg-slate-950/50 p-6 rounded-xl border border-slate-800 space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-slate-500">Event Name</label>
                    <input 
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg p-3 text-white focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
                      value={newEvent.name} onChange={e => setNewEvent({...newEvent, name: e.target.value})}
                      placeholder="e.g. Tech Talk 2024"
                    />
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                     <div className="space-y-2">
                        <label className="text-xs font-medium text-slate-500">Date & Time</label>
                        <div className="relative">
                            <input 
                              type="datetime-local"
                              className="w-full bg-slate-900 border border-slate-800 rounded-lg p-3 text-white focus:outline-none focus:border-indigo-500 transition pl-10"
                              value={newEvent.date} onChange={e => setNewEvent({...newEvent, date: e.target.value})}
                            />
                            <Calendar className="absolute left-3 top-3.5 text-slate-500 pointer-events-none" size={16}/>
                        </div>
                     </div>
                     <div className="space-y-2">
                        <label className="text-xs font-medium text-slate-500">Venue</label>
                        <div className="relative">
                            <input 
                              className="w-full bg-slate-900 border border-slate-800 rounded-lg p-3 text-white focus:outline-none focus:border-indigo-500 transition pl-10"
                              value={newEvent.venue} onChange={e => setNewEvent({...newEvent, venue: e.target.value})}
                              placeholder="e.g. Hall A"
                            />
                             <MapPin className="absolute left-3 top-3.5 text-slate-500 pointer-events-none" size={16}/>
                        </div>
                     </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-medium text-slate-500">Description</label>
                    <div className="relative">
                        <textarea 
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg p-3 text-white focus:outline-none focus:border-indigo-500 transition pl-10 min-h-[100px]"
                          value={newEvent.desc} onChange={e => setNewEvent({...newEvent, desc: e.target.value})}
                          placeholder="Event details..."
                        />
                        <FileText className="absolute left-3 top-3.5 text-slate-500 pointer-events-none" size={16}/>
                    </div>
                  </div>

                  <button 
                    onClick={handleAddEvent}
                    className="w-full bg-green-600 hover:bg-green-500 text-white font-bold py-3 rounded-lg transition shadow-lg shadow-green-900/20 active:scale-[0.98]"
                  >
                    Add to Local Store
                  </button>
               </div>
             </div>

             {/* Right: Lists */}
             <div className="space-y-6 flex flex-col h-full">
                 
                 {/* Drafts */}
                 <div className="flex-1 flex flex-col min-h-[200px]">
                    <div className="flex justify-between items-center mb-3">
                        <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider">📝 Draft Events</h2>
                        <button 
                          onClick={handlePush}
                          className="text-xs bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 px-3 py-1.5 rounded-full flex items-center gap-1.5 transition font-medium border border-indigo-500/20"
                        >
                            <UploadCloud size={14}/> Push All
                        </button>
                    </div>
                    <div className="bg-slate-950/30 rounded-xl p-2 flex-1 border border-dashed border-slate-700 overflow-y-auto max-h-[250px] custom-scrollbar">
                        {localEvents.filter(e => !e.synced).length === 0 ? (
                            <div className="h-full flex items-center justify-center text-slate-600 text-sm italic">
                                No local drafts
                            </div>
                        ) : (
                            localEvents.filter(e => !e.synced).map(evt => (
                                <div key={evt.event_id} className="bg-slate-800 p-3 rounded-lg mb-2 flex justify-between items-center group hover:bg-slate-750 transition">
                                    <div>
                                        <div className="font-bold text-slate-200 text-sm">{evt.event_name}</div>
                                        <div className="text-xs text-slate-500 flex items-center gap-1">
                                            <span>{new Date(evt.event_timestamp).toLocaleDateString()}</span>
                                            <span>•</span>
                                            <span>{evt.event_venue}</span>
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <button onClick={() => handlePushEvent(evt.event_id)} className="text-slate-500 hover:text-indigo-400 p-2 rounded transition">
                                            <UploadCloud size={16}/>
                                        </button>
                                        <button onClick={() => handleDeleteEvent(evt.event_id)} className="text-slate-500 hover:text-red-400 p-2 rounded transition">
                                            <Trash2 size={16}/>
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                 </div>

                 {/* Synced */}
                 <div className="flex-1 flex flex-col min-h-[200px]">
                    <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-3">🌐 Published on Network</h2>
                    <div className="bg-slate-950/30 rounded-xl p-2 flex-1 border border-slate-800 overflow-y-auto max-h-[250px] custom-scrollbar">
                        {localEvents.filter(e => e.synced).length === 0 ? (
                            <div className="h-full flex items-center justify-center text-slate-600 text-sm italic">
                                No published events
                            </div>
                        ) : (
                            localEvents.filter(e => e.synced).map(evt => (
                                <div key={evt.event_id} className="bg-slate-900 border border-slate-800 p-3 rounded-lg mb-2 flex justify-between items-center">
                                    <div className="flex items-center gap-3">
                                        <div className="w-1 h-8 rounded-full bg-green-500/50"></div>
                                        <div>
                                            <div className="font-bold text-green-400 text-sm">{evt.event_name}</div>
                                            <div className="text-xs text-slate-500">{new Date(evt.event_timestamp).toLocaleDateString()}</div>
                                        </div>
                                    </div>
                                    <button onClick={() => handleDeleteEvent(evt.event_id)} className="text-slate-600 hover:text-red-400 p-2 transition">
                                        <Trash2 size={14}/>
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                 </div>

                 <div className="text-right text-xs pt-2 border-t border-slate-800">
                    Status: <span className={clsx("font-bold tracking-wide", {
                        "text-amber-400": syncStatus === "UNSYNCED" || syncStatus === "UPLOADING",
                        "text-green-400": syncStatus === "SYNCED",
                        "text-slate-500": syncStatus === "IDLE"
                    })}>{syncStatus}</span>
                 </div>
             </div>
          </div>
        </div>
      </div>
    );
  }

  // --- Login / Create View ---
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 rounded-2xl shadow-xl border border-slate-800 overflow-hidden">
         
         {/* Tabs */}
         <div className="flex border-b border-slate-800 bg-slate-950/50">
            {(["join", "create", "check"] as Tab[]).map(tab => (
                <button 
                  key={tab}
                  onClick={() => { setActiveTab(tab); setAuthStatus({type:null, msg:""}); }}
                  className={clsx(
                      "flex-1 py-4 text-sm font-semibold capitalize transition-all relative overflow-hidden",
                      activeTab === tab 
                        ? "text-indigo-400" 
                        : "text-slate-500 hover:text-slate-300 hover:bg-slate-900"
                  )}
                >
                    {tab}
                    {activeTab === tab && (
                        <div className="absolute bottom-0 left-0 w-full h-0.5 bg-indigo-500 shadow-[0_-2px_8px_rgba(99,102,241,0.5)]"></div>
                    )}
                </button>
            ))}
         </div>

         <div className="p-8">
            <h2 className="text-xl font-bold text-white mb-6 text-center">
                {activeTab === "join" && "Enter Club Network"}
                {activeTab === "create" && "Request New Club"}
                {activeTab === "check" && "Check Request Status"}
            </h2>

            <div className="space-y-5">
               {activeTab === "join" && (
                   <>
                       <div>
                           <label className="block text-xs font-medium text-slate-400 mb-1.5">Roll Number</label>
                           <input 
                                type="text"
                                placeholder="Roll Number (e.g., 210101)"
                                className="w-full bg-slate-950 border border-slate-700 rounded p-3 text-white focus:ring-2 focus:ring-blue-500 outline-none"
                                value={joinForm.rollNo}
                                onChange={e => setJoinForm({ ...joinForm, rollNo: e.target.value })}
                            />
                       </div>
                       <div>
                           <label className="block text-xs font-medium text-slate-400 mb-1.5">Club Secret</label>
                           <input 
                              type="password"
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-white focus:border-indigo-500 outline-none transition"
                              placeholder="Provided by Admin"
                              value={joinForm.secret} onChange={e => setJoinForm({...joinForm, secret: e.target.value})}
                           />
                       </div>
                       <button 
                           onClick={handleJoin}
                           disabled={isAuthenticating}
                           className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-semibold transition shadow-lg shadow-indigo-900/20 active:scale-[0.98] mt-2 disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-2"
                       >
                           {isAuthenticating ? <Loader2 className="animate-spin" size={20}/> : "Connect to Club"}
                       </button>
                   </>
               )}

               {activeTab === "create" && (
                   <>
                       <div>
                           <label className="block text-xs font-medium text-slate-400 mb-1.5">Club Name</label>
                           <input 
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-white focus:border-indigo-500 outline-none transition"
                              placeholder="e.g. Robotics Club"
                              value={createForm.name} onChange={e => setCreateForm({...createForm, name: e.target.value})}
                           />
                       </div>
                       <div>
                           <label className="block text-xs font-medium text-slate-400 mb-1.5">Proposed Secret</label>
                           <input 
                              type="password"
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-white focus:border-indigo-500 outline-none transition"
                              placeholder="For authentication"
                              value={createForm.secret} onChange={e => setCreateForm({...createForm, secret: e.target.value})}
                           />
                       </div>
                       <div>
                           <label className="block text-xs font-medium text-slate-400 mb-1.5">Creator Name</label>
                           <input 
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-white focus:border-indigo-500 outline-none transition"
                              placeholder="Your Name"
                              value={createForm.creator} onChange={e => setCreateForm({...createForm, creator: e.target.value})}
                           />
                       </div>
                       <button 
                            onClick={handleCreate}
                            className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-semibold transition shadow-lg shadow-indigo-900/20 active:scale-[0.98] mt-2"
                       >
                           Submit Request
                       </button>
                   </>
               )}

               {activeTab === "check" && (
                   <>
                        <div>
                           <label className="block text-xs font-medium text-slate-400 mb-1.5">Club Secret</label>
                           <input 
                              type="password"
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-white focus:border-indigo-500 outline-none transition"
                              placeholder="Enter secret used in request"
                              value={checkSecret} onChange={e => setCheckSecret(e.target.value)}
                           />
                       </div>
                        <button 
                            onClick={handleCheck}
                            className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold transition mt-2"
                       >
                           Check Status
                       </button>

                       {checkResults && (
                           <div className="mt-4 space-y-2 max-h-[200px] overflow-y-auto custom-scrollbar">
                                {checkResults.length === 0 ? (
                                    <div className="text-center text-slate-500 text-sm py-4">No requests found</div>
                                ) : (
                                    checkResults.map((req) => (
                                        <div key={req.request_id} className="bg-slate-800 p-3 rounded-lg border border-slate-700/50">
                                            <div className="font-bold text-slate-200">{req.club_name}</div>
                                            <div className="text-xs text-slate-500">By {req.creator_name}</div>
                                            <div className={clsx("text-xs font-bold mt-2 px-2 py-1 rounded inline-block", 
                                                req.status === 'approved' ? 'bg-green-500/10 text-green-400' : 
                                                req.status === 'rejected' ? 'bg-red-500/10 text-red-400' : 'bg-amber-500/10 text-amber-400'
                                            )}>
                                                {req.status?.toUpperCase() || "PENDING"}
                                            </div>
                                        </div>
                                    ))
                                )}
                           </div>
                       )}
                   </>
               )}

               {authStatus.msg && (
                   <div className={clsx("mt-4 p-3 rounded-lg flex items-center justify-center gap-2 text-sm font-medium animate-in fade-in slide-in-from-top-2", 
                       authStatus.type === "error" ? "bg-red-500/10 text-red-400 border border-red-500/20" :
                       authStatus.type === "success" ? "bg-green-500/10 text-green-400 border border-green-500/20" :
                       "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                   )}>
                       {authStatus.type === "loading" && <Loader2 className="animate-spin" size={16}/>}
                       {authStatus.type === "success" && <CheckCircle2 size={16}/>}
                       {authStatus.type === "error" && <AlertCircle size={16}/>}
                       {authStatus.msg}
                   </div>
               )}
            </div>
         </div>
      </div>
    </div>
  );
}
