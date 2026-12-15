import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, formatINR, shortHash } from '../lib/api';

export default function TrustedCircleView({ connections, onRefresh }) {
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [maxLimit, setMaxLimit] = useState('25000');
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiFetch(`/api/users/search?q=${encodeURIComponent(query)}`);
        if (active) setSearchResults(res.users || []);
      } catch {
        // ignore
      } finally {
        if (active) setSearching(false);
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, connections]);

  async function sendRequest(targetId) {
    setBusyId(targetId);
    setFeedback('');
    try {
      await apiFetch('/api/connections/request', {
        method: 'POST',
        body: JSON.stringify({ targetId, maxDelegateRupees: Number(maxLimit) || 25000 }),
      });
      setFeedback('Mutual payment-sharing request sent!');
      await onRefresh();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function respond(connId, action) {
    setBusyId(connId);
    setFeedback('');
    try {
      await apiFetch(`/api/connections/${connId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setFeedback(
        action === 'ACCEPT'
          ? 'Mutual payment-sharing accepted! You can now forward merchant payments to each other.'
          : 'Connection request declined.'
      );
      await onRefresh();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function revoke(connId) {
    setBusyId(connId);
    try {
      await apiFetch(`/api/connections/${connId}/revoke`, { method: 'POST' });
      setFeedback('Trust connection revoked.');
      await onRefresh();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="space-y-6">
      {/* Info Banner */}
      <div className="bg-gradient-to-r from-[#5f259f] to-indigo-700 text-white rounded-3xl p-5 shadow-lg shadow-purple-500/15">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-2xl bg-white/15 shrink-0">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-extrabold text-lg">Mutual Trusted Payment Circle</h2>
            <p className="text-xs sm:text-sm text-purple-100 mt-1 leading-relaxed">
              Only users who have <strong>mutually accepted</strong> payment-sharing consent can forward merchant bills to one another. Every trust handshake is SHA-256 hashed and revocable anytime.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200 text-[#5f259f] text-xs font-bold">
          {feedback}
        </div>
      )}

      {/* Incoming Mutual Consent Requests */}
      {connections.incoming.length > 0 && (
        <section className="bg-white rounded-3xl border-2 border-amber-200 p-4 sm:p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600" />
            Incoming Payment-Sharing Requests ({connections.incoming.length})
          </h3>
          <div className="space-y-2.5">
            {connections.incoming.map((c) => (
              <div
                key={c.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-amber-50/70 border border-amber-100"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-full text-white font-bold flex items-center justify-center text-sm shrink-0"
                    style={{ backgroundColor: c.peer.avatarColor }}
                  >
                    {c.peer.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <p className="font-bold text-sm text-slate-900">{c.peer.name}</p>
                    <p className="text-xs text-slate-600">
                      {c.peer.upiId} • Limit {formatINR(c.maxDelegatePaise)}/tx
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={busyId === c.id}
                    onClick={() => respond(c.id, 'REJECT')}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-red-50 hover:text-red-600 flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" /> Decline
                  </button>
                  <button
                    disabled={busyId === c.id}
                    onClick={() => respond(c.id, 'ACCEPT')}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 flex items-center gap-1 shadow-sm"
                  >
                    <Check className="w-3.5 h-3.5" /> Accept Mutual Sharing
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Mutually Connected Contacts */}
      <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            Accepted Trusted Contacts ({connections.accepted.length})
          </h3>
        </div>

        {connections.accepted.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            No accepted trusted contacts yet. Search and connect with a user below!
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {connections.accepted.map((c) => (
              <div
                key={c.id}
                className="p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/40 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-full text-white font-bold flex items-center justify-center text-sm shrink-0"
                    style={{ backgroundColor: c.peer.avatarColor }}
                  >
                    {c.peer.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 truncate">{c.peer.name}</p>
                    <p className="text-xs text-slate-600 truncate">{c.peer.upiId}</p>
                    <p className="text-[10px] font-mono text-emerald-700 flex items-center gap-1 mt-0.5">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      {shortHash(c.connectionHash, 8, 6)} • Max {formatINR(c.maxDelegatePaise)}
                    </p>
                  </div>
                </div>
                <button
                  disabled={busyId === c.id}
                  onClick={() => revoke(c.id)}
                  title="Revoke payment sharing"
                  className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition shrink-0"
                >
                  <UserX className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Discover & Connect Users */}
      <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#5f259f]" />
            Add Trusted User
          </h3>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-medium">Per-Tx Limit:</span>
            <select
              value={maxLimit}
              onChange={(e) => setMaxLimit(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-800"
            >
              <option value="2000">₹2,000</option>
              <option value="5000">₹5,000</option>
              <option value="10000">₹10,000</option>
              <option value="25000">₹25,000</option>
            </select>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, phone, or UPI ID (e.g. rohan@paysure)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
          />
        </div>

        <div className="space-y-2">
          {searching && searchResults.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">Searching PaySure directory...</p>
          ) : (
            searchResults.map((u) => {
              const status = u.connection?.status;
              return (
                <div
                  key={u.id}
                  className="flex items-center justify-between p-3 rounded-2xl border border-slate-100 hover:border-slate-200 bg-slate-50/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-full text-white font-bold flex items-center justify-center text-sm shrink-0"
                      style={{ backgroundColor: u.avatarColor }}
                    >
                      {u.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-slate-900 truncate">{u.name}</p>
                      <p className="text-xs text-slate-500 truncate">{u.upiId} • {u.phone}</p>
                    </div>
                  </div>
                  {status === 'ACCEPTED' ? (
                    <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-700 text-xs font-bold shrink-0">
                      Connected
                    </span>
                  ) : status === 'PENDING' ? (
                    <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-800 text-xs font-bold shrink-0">
                      Pending
                    </span>
                  ) : (
                    <button
                      disabled={busyId === u.id}
                      onClick={() => sendRequest(u.id)}
                      className="px-3.5 py-2 rounded-xl bg-[#5f259f] hover:bg-purple-800 text-white text-xs font-bold transition shrink-0"
                    >
                      {busyId === u.id ? 'Sending...' : 'Send Trust Invite'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
