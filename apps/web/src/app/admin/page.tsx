"use client";

import { useState, useEffect } from "react";
import { useSocket } from "@/hooks/useSocket";
import { Activity, Shield, Users, Calendar, Check, X, Bell } from "lucide-react";
import clsx from "clsx";

const ADMIN_SECRET = "admin_secret_123";

type Club = {
  club_id: string;
  club_name: string;
  club_secret: string;
};

type ClubRequest = {
  request_id: string;
  club_name: string;
  club_secret: string;
  creator_name: string;
  status: string;
};

type ClubEvent = {
  club_id: string;
  club_name: string;
  event_id: string | null;
  event_name: string | null;
  event_description: string | null;
  event_venue: string | null;
  event_timestamp: number | null;
};

type FullStateMessage = {
  kind: "full_state";
  events?: ClubEvent[];
  requests?: ClubRequest[];
  clubs?: Club[];
};

export default function AdminPage() {
  const { status, send, addListener } = useSocket();
  const [hasAccess, setHasAccess] = useState(false);
  const [data, setData] = useState<{ clubs: Club[]; events: ClubEvent[]; requests: ClubRequest[] }>({
    clubs: [],
    events: [],
    requests: []
  });

  useEffect(() => {
    // Auto-login on connect
    if (status === "CONNECTED") {
        send({ kind: "admin_handshake", secret: ADMIN_SECRET });
    }
  }, [status, send]);

  useEffect(() => {
    const removeListener = addListener((msg: unknown) => {
        if (typeof msg === "object" && msg !== null && "kind" in msg && msg.kind === "full_state") {
            const fullStateMsg = msg as FullStateMessage;
            setHasAccess(true);
            setData({
                clubs: fullStateMsg.clubs || [],
                events: fullStateMsg.events || [],
                requests: fullStateMsg.requests || []
            });
        }
    });
    return removeListener;
  }, [addListener]);

  const sendOp = (op: string, clubId: string, eventId: string, promptText?: string) => {
      let message = "";
      if (promptText) {
          const res = prompt(promptText);
          if (res === null) return;
          message = res;
      }
      
      // Confirm for major actions
      if (op.includes("CLUB") && !confirm("Are you sure?")) return;

      send({
          kind: "operation",
          op,
          club_id: clubId,
          event_id: eventId,
          message
      });
  };

  if (!hasAccess) {
      return (
          <div className="min-h-screen flex items-center justify-center bg-gray-50 text-gray-500">
               <div className="text-center">
                   <Shield size={48} className="mx-auto mb-4 text-gray-300" />
                   {status === "CONNECTED" ? "Verifying Admin Access..." : "Connecting to Server..."}
               </div>
          </div>
      );
  }

  // Helper to group events by date
  const groupedEvents = data.events.reduce((acc, evt) => {
      const date = evt.event_timestamp ? new Date(evt.event_timestamp).toDateString() : "Unscheduled";
      if (!acc[date]) acc[date] = [];
      acc[date].push(evt);
      return acc;
  }, {} as Record<string, ClubEvent[]>);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-800 p-8">
        <div className="max-w-7xl mx-auto">
            <header className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-3">
                    <Shield className="text-indigo-600" size={32} />
                    <h1 className="text-2xl font-bold text-gray-900">Central Admin Dashboard</h1>
                </div>
                <div className="flex items-center gap-2 px-3 py-1 bg-white rounded-full shadow-sm border border-gray-200">
                    <div className={clsx("w-2 h-2 rounded-full", status === "CONNECTED" ? "bg-green-500" : "bg-red-500")}/>
                    <span className="text-sm font-medium text-gray-600">{status}</span>
                </div>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Left Column: Requests & Clubs */}
                <div className="space-y-8">
                    {/* Requests */}
                    <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-indigo-50/50">
                            <h2 className="font-semibold text-indigo-900 flex items-center gap-2">
                                <Activity size={18} /> Pending Requests
                            </h2>
                            <span className="bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full text-xs font-bold">
                                {data.requests.length}
                            </span>
                        </div>
                        <div className="divide-y divide-gray-50">
                            {data.requests.length === 0 ? (
                                <div className="p-8 text-center text-gray-400 text-sm">No pending requests</div>
                            ) : (
                                data.requests.map((req) => (
                                    <div key={req.request_id} className="p-4 hover:bg-gray-50 transition">
                                        <div className="flex justify-between items-start mb-2">
                                            <div>
                                                <div className="font-bold text-gray-900">{req.club_name}</div>
                                                <div className="text-xs text-gray-500">By {req.creator_name}</div>
                                            </div>
                                            <div className="font-mono text-xs bg-gray-100 px-2 py-1 rounded">
                                                {req.club_secret}
                                            </div>
                                        </div>
                                        <div className="flex gap-2 mt-2">
                                            <button 
                                                onClick={() => sendOp("APPROVE_CLUB", req.request_id, "req")}
                                                className="flex-1 bg-green-50 text-green-700 hover:bg-green-100 py-1.5 rounded text-xs font-semibold"
                                            >
                                                Approve
                                            </button>
                                            <button 
                                                onClick={() => sendOp("REJECT_CLUB", req.request_id, "req")}
                                                className="flex-1 bg-red-50 text-red-700 hover:bg-red-100 py-1.5 rounded text-xs font-semibold"
                                            >
                                                Reject
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Clubs */}
                    <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                         <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <h2 className="font-semibold text-gray-900 flex items-center gap-2">
                                <Users size={18} /> Registered Clubs
                            </h2>
                            <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full text-xs font-bold">
                                {data.clubs.length}
                            </span>
                        </div>
                         <div className="max-h-[400px] overflow-y-auto divide-y divide-gray-50">
                            {data.clubs.map((club) => (
                                <div key={club.club_id} className="p-3">
                                    <div className="font-medium text-gray-800">{club.club_name}</div>
                                    <div className="text-xs text-gray-400 font-mono mt-1">{club.club_id}</div>
                                </div>
                            ))}
                         </div>
                    </div>
                </div>

                {/* Right Column: Events Feed */}
                <div className="lg:col-span-2">
                    <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden min-h-[600px]">
                        <div className="p-4 border-b border-gray-100 bg-gray-50/50">
                            <h2 className="font-semibold text-gray-900 flex items-center gap-2">
                                <Calendar size={18} /> Live Events Feed
                            </h2>
                        </div>
                        
                        <div className="p-6 space-y-8">
                             {(Object.entries(groupedEvents) as [string, ClubEvent[]][]).map(([date, events]) => (
                                 <div key={date}>
                                     <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4 border-b border-gray-100 pb-2">
                                         {date}
                                     </h3>
                                     <div className="space-y-3">
                                         {events.map((evt) => (
                                             <div key={evt.event_id || Math.random()} className="bg-white border border-gray-100 rounded-lg p-4 shadow-sm hover:shadow-md transition">
                                                 <div className="flex justify-between items-start">
                                                     <div>
                                                         <div className="flex items-center gap-2">
                                                             <h4 className="font-bold text-gray-900">{evt.event_name}</h4>
                                                             <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 font-medium">
                                                                 {evt.club_name}
                                                             </span>
                                                         </div>
                                                         <div className="text-sm text-gray-600 mt-1 flex items-center gap-2">
                                                             <span>📍 {evt.event_venue}</span>
                                                             <span>•</span>
                                                             <span>{evt.event_timestamp ? new Date(evt.event_timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : "No Time"}</span>
                                                         </div>
                                                         <p className="text-gray-500 text-sm mt-3 leading-relaxed">
                                                             {evt.event_description}
                                                         </p>
                                                     </div>
                                                     <div className="flex flex-col gap-2">
                                                         {evt.event_id ? (
                                                             <>
                                                                 <button 
                                                                    onClick={() => sendOp("EVENT_ACCEPTED", evt.club_id, evt.event_id!, "Enter acceptance message (optional):")}
                                                                    title="Accept"
                                                                    className="p-2 bg-green-50 text-green-600 rounded hover:bg-green-100 transition"
                                                                 >
                                                                     <Check size={18} />
                                                                 </button>
                                                                 <button 
                                                                    onClick={() => sendOp("EVENT_REJECTED", evt.club_id, evt.event_id!, "Enter reason for rejection:")}
                                                                    title="Reject"
                                                                    className="p-2 bg-red-50 text-red-600 rounded hover:bg-red-100 transition"
                                                                 >
                                                                     <X size={18} />
                                                                 </button>
                                                                 <button 
                                                                    onClick={() => sendOp("EVENT_NOTIFICATION", evt.club_id, evt.event_id!, "Enter notification message:")}
                                                                    title="Notify"
                                                                    className="p-2 bg-yellow-50 text-yellow-600 rounded hover:bg-yellow-100 transition"
                                                                 >
                                                                     <Bell size={18} />
                                                                 </button>
                                                             </>
                                                         ) : (
                                                             <span className="text-gray-400 text-xs text-center py-2">No Actions</span>
                                                         )}
                                                     </div>
                                                 </div>
                                             </div>
                                         ))}
                                     </div>
                                 </div>
                             ))}
                             
                             {data.events.length === 0 && (
                                 <div className="text-center py-20">
                                     <Calendar size={48} className="mx-auto text-gray-200 mb-4" />
                                     <p className="text-gray-400">No active events scheduled</p>
                                 </div>
                             )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
  );
}
