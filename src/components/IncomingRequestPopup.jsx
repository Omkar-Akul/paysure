import { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Lock,
  MessageSquarePlus,
  ShieldCheck,
  Store,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatINR, formatTime } from '../lib/api';

const QUICK_REASONS = [
  'Over my daily budget',
  'Not available right now',
  'Please verify merchant bill',
  'Pay yourself for this one',
];

export default function IncomingRequestPopup({
  request,
  userBalancePaise,
  onClose,
  onResolved,
}) {
  const [mode, setMode] = useState('review'); // 'review' | 'approve' | 'reject'
  const [message, setMessage] = useState('');
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!request) return null;

  const hasSufficientBalance = userBalancePaise >= request.amountPaise;

  async function handleApprove(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch(`/api/payments/requests/${request.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ pin, message }),
      });
      onResolved(res);
    } catch (err) {
      setError(err.message || 'Authorization failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleReject(e) {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Please enter or select a reason for rejecting this payment.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch(`/api/payments/requests/${request.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      onResolved(res);
    } catch (err) {
      setError(err.message || 'Rejection failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden animate-pop max-h-[94vh] flex flex-col">
        {/* Urgent Header */}
        <div className="bg-gradient-to-r from-[#5f259f] via-purple-700 to-indigo-700 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-400/20 text-amber-300">
              <BellRing className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-purple-200">
                Payment Request Alert
              </p>
              <h3 className="font-extrabold text-base">Pay on Behalf Request</h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/15"
            aria-label="Minimize popup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Who is Requesting */}
          <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-purple-50 border border-purple-100">
            <div
              className="w-11 h-11 rounded-full text-white font-bold flex items-center justify-center shrink-0"
              style={{ backgroundColor: request.requester?.avatarColor || '#5f259f' }}
            >
              {(request.requester?.name || 'U').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase text-purple-700">Requested By</p>
              <p className="font-extrabold text-sm text-slate-900 truncate">
                {request.requester?.name}
              </p>
              <p className="text-xs text-slate-600 truncate">
                {request.requester?.upiId} • {formatTime(request.createdAt)}
              </p>
            </div>
          </div>

          {/* How Much & Where */}
          <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-slate-50/70">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Amount Requested
              </span>
              <span className="text-3xl font-extrabold text-slate-900">
                {formatINR(request.amountPaise)}
              </span>
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                  <Store className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase text-slate-500">
                    Paying At Merchant
                  </p>
                  <p className="font-bold text-sm text-slate-900 truncate">
                    {request.merchant?.name}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {request.merchant?.upiId} • {request.merchant?.category}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-1 rounded-full shrink-0">
                <ShieldCheck className="w-3 h-3" /> QR Verified
              </span>
            </div>

            {request.requesterNote && (
              <div className="pt-2.5 border-t border-slate-200">
                <p className="text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Note from {request.requester?.name}
                </p>
                <p className="text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-xl px-3 py-2">
                  “{request.requesterNote}”
                </p>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              {error}
            </div>
          )}

          {/* Review Action Buttons */}
          {mode === 'review' && (
            <div className="space-y-3 pt-1">
              {!hasSufficientBalance && (
                <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                  Your balance ({formatINR(userBalancePaise)}) is lower than this request. Top up wallet or decline.
                </p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('reject');
                  }}
                  className="py-3.5 rounded-2xl border-2 border-red-200 text-red-600 font-bold text-sm hover:bg-red-50 flex items-center justify-center gap-1.5 transition"
                >
                  <XCircle className="w-4 h-4" /> Decline
                </button>
                <button
                  type="button"
                  disabled={!hasSufficientBalance}
                  onClick={() => {
                    setError('');
                    setMode('approve');
                  }}
                  className="py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-1.5 disabled:opacity-40 transition"
                >
                  <CheckCircle2 className="w-4 h-4" /> Pay on Behalf
                </button>
              </div>
            </div>
          )}

          {/* Approve + Write Message + Enter PIN */}
          {mode === 'approve' && (
            <form onSubmit={handleApprove} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <MessageSquarePlus className="w-3.5 h-3.5 text-emerald-600" />
                  Write a Message to {request.requester?.name} (Optional)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="e.g. Done! Enjoy your coffee."
                  className="w-full rounded-2xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center justify-center gap-1">
                  <Lock className="w-3.5 h-3.5" /> Enter Your UPI PIN to Authorize
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full text-center tracking-[0.6em] text-2xl font-bold py-3 rounded-2xl border-2 border-slate-200 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('review')}
                  className="py-3 rounded-2xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading || pin.length < 4}
                  className="py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 disabled:opacity-50"
                >
                  {loading ? 'Mining Block...' : `Pay ${formatINR(request.amountPaise)}`}
                </button>
              </div>
            </form>
          )}

          {/* Reject + Reason */}
          {mode === 'reject' && (
            <form onSubmit={handleReject} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Reason for Rejecting (Sent to {request.requester?.name})
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {QUICK_REASONS.map((qr) => (
                    <button
                      key={qr}
                      type="button"
                      onClick={() => setReason(qr)}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                        reason === qr
                          ? 'bg-red-600 text-white border-red-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-red-300'
                      }`}
                    >
                      {qr}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  maxLength={180}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Write a clear reason..."
                  className="w-full rounded-2xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('review')}
                  className="py-3 rounded-2xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading || !reason.trim()}
                  className="py-3 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-lg shadow-red-600/20 disabled:opacity-50"
                >
                  {loading ? 'Sending...' : 'Confirm Reject'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
