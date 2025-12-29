import Link from "next/link";
import { ArrowRight, Shield, Users } from "lucide-react";

export default function Home() {
  return (
    <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-8">
      <div className="max-w-4xl w-full text-center space-y-12">
        
        <div className="space-y-4">
          <h1 className="text-6xl font-bold tracking-tight bg-gradient-to-r from-blue-500 via-purple-500 to-pink-500 bg-clip-text text-transparent">
            Club Network
          </h1>
          <p className="text-gray-400 text-xl max-w-2xl mx-auto">
            The central hub for student organizations. Manage events, synchronization, and compliance in one unified system.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-2xl mx-auto">
          <Link href="/club" className="group relative block p-8 bg-zinc-900 rounded-2xl border border-zinc-800 hover:border-zinc-700 transition">
            <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 to-transparent opacity-0 group-hover:opacity-100 rounded-2xl transition" />
            <Users className="w-10 h-10 text-blue-500 mb-4" />
            <h2 className="text-2xl font-bold mb-2 flex items-center gap-2">
              For Clubs <ArrowRight className="w-5 h-5 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition" />
            </h2>
            <p className="text-gray-400">
              Access your club terminal, manage events, and sync data with the central server.
            </p>
          </Link>

          <Link href="/admin" className="group relative block p-8 bg-zinc-900 rounded-2xl border border-zinc-800 hover:border-zinc-700 transition">
            <div className="absolute inset-0 bg-gradient-to-br from-purple-500/10 to-transparent opacity-0 group-hover:opacity-100 rounded-2xl transition" />
            <Shield className="w-10 h-10 text-purple-500 mb-4" />
            <h2 className="text-2xl font-bold mb-2 flex items-center gap-2">
              For Admins <ArrowRight className="w-5 h-5 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition" />
            </h2>
            <p className="text-gray-400">
              Monitor network activity, approve requests, and moderate events in real-time.
            </p>
          </Link>
        </div>

      </div>
    </div>
  );
}
