"use client";

import { useState, useEffect, useMemo } from "react";
import { useSocket } from "@/hooks/useSocket";
import { Calendar as CalendarIcon, MapPin, Clock, ChevronLeft, ChevronRight, Terminal } from "lucide-react";
import clsx from "clsx";
import Link from "next/link";

type ClubEvent = {
  club_id: string;
  club_name: string;
  event_id: string | null;
  event_name: string | null;
  event_description: string | null;
  event_venue: string | null;
  event_timestamp: number | null;
};

type CalendarDataMessage = {
  kind: "calendar_data";
  events: ClubEvent[];
};

export default function ClubCalendarPage() {
  const { status, send, addListener } = useSocket();
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null); // Start null to avoid mismatch
  const [currentMonth, setCurrentMonth] = useState<Date | null>(null);

  useEffect(() => {
    // Delay slightly to avoid synchronous state update warning and ensure client-side rendering matches
    const timer = setTimeout(() => {
      setSelectedDate(new Date());
      setCurrentMonth(new Date());
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Connect and Fetch
  useEffect(() => {
    if (status === "CONNECTED") {
      send({ kind: "calendar_handshake" });
    }
  }, [status, send]);

  useEffect(() => {
    const removeListener = addListener((msg: unknown) => {
      if (typeof msg === "object" && msg !== null && "kind" in msg && msg.kind === "calendar_data") {
        const calMsg = msg as CalendarDataMessage;
        setEvents(calMsg.events || []);
        setLoading(false);
      }
    });
    return removeListener;
  }, [addListener]);

  // Calendar Helpers
  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    return new Date(year, month + 1, 0).getDate();
  };

  const getFirstDayOfMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    return new Date(year, month, 1).getDay();
  };

  const daysInMonth = currentMonth ? getDaysInMonth(currentMonth) : 0;
  const firstDay = currentMonth ? getFirstDayOfMonth(currentMonth) : 0;
  
  const calendarDays = useMemo(() => {
      if (!currentMonth) return [];
      const days = [];
      // Empty slots for previous month
      for (let i = 0; i < firstDay; i++) {
          days.push(null);
      }
      // Actual days
      for (let i = 1; i <= daysInMonth; i++) {
          days.push(i);
      }
      return days;
  }, [daysInMonth, firstDay, currentMonth]);

  const changeMonth = (delta: number) => {
      if (!currentMonth) return;
      const newDate = new Date(currentMonth);
      newDate.setMonth(newDate.getMonth() + delta);
      setCurrentMonth(newDate);
  };

  const isSameDay = (d1: Date, d2: Date) => {
      return d1.getFullYear() === d2.getFullYear() &&
             d1.getMonth() === d2.getMonth() &&
             d1.getDate() === d2.getDate();
  };

  // Group events by local date string for easy lookup in calendar (dots)
  const eventsByDate = useMemo(() => {
      const map: Record<string, number> = {};
      events.forEach(e => {
          if (e.event_timestamp) {
              // Create local date string key
              const d = new Date(e.event_timestamp);
              const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
              map[key] = (map[key] || 0) + 1;
          }
      });
      return map;
  }, [events]);

  const selectedDateEvents = useMemo(() => {
      if (!selectedDate) return [];
      return events.filter(e => {
          if (!e.event_timestamp) return false;
          return isSameDay(new Date(e.event_timestamp), selectedDate);
      }).sort((a, b) => (a.event_timestamp || 0) - (b.event_timestamp || 0));
  }, [events, selectedDate]);

  const getDayEventsCount = (day: number) => {
      if (!currentMonth) return 0;
      const key = `${currentMonth.getFullYear()}-${currentMonth.getMonth()}-${day}`;
      return eventsByDate[key] || 0;
  };

  if (!selectedDate || !currentMonth) {
      return <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-500">Initializing Calendar...</div>;
  }


  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-8 flex items-center justify-center">
        <div className="w-full max-w-6xl">
            {/* Header */}
            <header className="flex items-center justify-between mb-8 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-4">
                     <div className="p-3 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
                         <CalendarIcon className="text-indigo-400" size={32} />
                     </div>
                     <div>
                         <h1 className="text-2xl font-bold text-white tracking-tight">Global Club Calendar</h1>
                         <div className="flex items-center gap-2 text-xs text-slate-500 font-mono mt-1">
                            <span className={clsx("w-2 h-2 rounded-full", status === "CONNECTED" ? "bg-green-500" : "bg-red-500")}/>
                            {status === "CONNECTED" ? "LIVE DATA STREAM" : "CONNECTING..."}
                         </div>
                     </div>
                </div>
                <Link href="/club" className="flex items-center gap-2 text-slate-400 hover:text-white transition px-4 py-2 hover:bg-slate-900 rounded-lg">
                    <Terminal size={16}/> Back to Terminal
                </Link>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                
                {/* Left: Calendar Grid */}
                <div className="lg:col-span-7 bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl">
                    <div className="flex items-center justify-between mb-6">
                        <button onClick={() => changeMonth(-1)} className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition">
                            <ChevronLeft size={20}/>
                        </button>
                        <h2 className="text-xl font-bold text-white">
                            {currentMonth.toLocaleString('default', { month: 'long', year: 'numeric' })}
                        </h2>
                        <button onClick={() => changeMonth(1)} className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition">
                            <ChevronRight size={20}/>
                        </button>
                    </div>

                    <div className="grid grid-cols-7 mb-4">
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                            <div key={day} className="text-center text-xs font-bold text-slate-500 uppercase tracking-widest py-2">
                                {day}
                            </div>
                        ))}
                    </div>

                    <div className="grid grid-cols-7 gap-2">
                        {calendarDays.map((day, idx) => {
                            if (day === null) return <div key={`empty-${idx}`} className="aspect-square"></div>;
                            
                            const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
                            const isSelected = isSameDay(date, selectedDate);
                            const isToday = isSameDay(date, new Date());
                            const count = getDayEventsCount(day);

                            return (
                                <button
                                    key={day}
                                    onClick={() => setSelectedDate(date)}
                                    className={clsx(
                                        "aspect-square rounded-xl flex flex-col items-center justify-center relative transition-all duration-200 border",
                                        isSelected 
                                            ? "bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-900/40 transform scale-105" 
                                            : "bg-slate-950/50 border-slate-800/50 text-slate-400 hover:bg-slate-800 hover:border-slate-700",
                                        isToday && !isSelected && "ring-1 ring-amber-500/50 text-amber-400"
                                    )}
                                >
                                    <span className={clsx("text-lg font-medium", isSelected ? "text-white" : "text-slate-300")}>{day}</span>
                                    
                                    {/* Event Dots */}
                                    <div className="flex gap-0.5 mt-1 h-1.5 justify-center">
                                        {count > 0 && Array.from({length: Math.min(count, 3)}).map((_, i) => (
                                            <div key={i} className={clsx(
                                                "w-1 h-1 rounded-full",
                                                isSelected ? "bg-white/70" : "bg-indigo-500"
                                            )}/>
                                        ))}
                                    </div>
                                    {isToday && <div className="absolute top-1 right-1 w-1.5 h-1.5 bg-amber-500 rounded-full"></div>}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Right: Event List */}
                <div className="lg:col-span-5 flex flex-col h-full min-h-[500px]">
                    <div className="bg-slate-900 rounded-2xl border border-slate-800 flex-1 overflow-hidden flex flex-col shadow-xl">
                        <div className="p-5 border-b border-slate-800 bg-slate-950/30">
                            <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                                <span className="text-slate-400 font-normal">Events for</span>
                                {selectedDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                            </h3>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
                            {loading ? (
                                <div className="h-full flex items-center justify-center text-slate-500 animate-pulse">
                                    Loading events...
                                </div>
                            ) : selectedDateEvents.length === 0 ? (
                                <div className="h-full flex flex-col items-center justify-center text-slate-600 space-y-3 p-8">
                                    <CalendarIcon size={48} className="opacity-20" />
                                    <p className="text-sm">No events scheduled for this day</p>
                                </div>
                            ) : (
                                selectedDateEvents.map((evt, idx) => (
                                    <div key={evt.event_id || `evt-${idx}`} className="bg-slate-800/50 hover:bg-slate-800 border border-slate-700/50 rounded-xl p-4 transition-all group">
                                        <div className="flex justify-between items-start mb-2">
                                            <div className="flex-1">
                                                <h4 className="font-bold text-slate-200 text-lg">{evt.event_name}</h4>
                                                <div className="inline-block mt-1 px-2 py-0.5 bg-indigo-500/10 text-indigo-400 text-xs rounded-full font-medium border border-indigo-500/20">
                                                    {evt.club_name}
                                                </div>
                                            </div>
                                            {evt.event_timestamp && (
                                                <div className="flex items-center gap-1.5 text-xs font-mono text-slate-400 bg-slate-950/50 px-2 py-1 rounded">
                                                    <Clock size={12}/>
                                                    {new Date(evt.event_timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                                                </div>
                                            )}
                                        </div>
                                        
                                        <div className="space-y-2 mt-3">
                                            {evt.event_venue && (
                                                <div className="flex items-center gap-2 text-xs text-slate-400">
                                                    <MapPin size={14} className="text-slate-500"/>
                                                    {evt.event_venue}
                                                </div>
                                            )}
                                            {evt.event_description && (
                                                <p className="text-sm text-slate-400 leading-relaxed border-t border-slate-700/50 pt-2 mt-2">
                                                    {evt.event_description}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>

            </div>
        </div>
    </div>
  );
}
