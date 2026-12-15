import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Forward,
  Lock,
  MessageSquareText,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatINR, shortHash } from '../lib/api';

export default function ScanPayFlow({
  verifiedQr,
  user,
  acceptedConnections,
  activeOutgoingRequest,
  onClose,
  onPaymentComplete,
  onForwardCreated,
  onClearOutgoing,
  onOpenTrustedCircle,
}) {
  const [amount, setAmount] = useState(
    verifiedQr?.presetAmountPaise ? String(verifiedQr.presetAmountPaise / 100) : ''
  );
  const [note, setNote] = useState(
    verifiedQr?.orderId ? `Order #${verifiedQr.orderId}` : ''
  );
  // 'choose' | 'pin' | 'forward' | 'waiting' | 'success' | 'rejected'
  const [stage, setStage] = useState(activeOutgoingRequest ? 'waiting' : 'choose');
  const [pin, setPin] = useState('');
  const [selectedPeerId, setSelectedPeerId] = useState(
    acceptedConnections?.[0]?.peer?.id || ''
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);

  // Sync live updates when activeOutgoingRequest transitions to APPROVED or REJECTED via WebSocket
  useEffect(() => {
    if (!activeOutgoingRequest) return;
    if (activeOutgoingRequest.status === 'PENDING') {
      setStage('waiting');
    } else if (activeOutgoingRequest.status === 'APPROVED') {
      setReceipt({
        kind: 'DELEGATED_PAY',
        amountPaise: activeOutgoingRequest.amountPaise,
        merchantName: activeOutgoingRequest.merchant?.name,
        merchantUpi: activeOutgoingRequest.merchant?.upiId,
        paidByName: activeOutgoingRequest.payer?.name,
        paidByUpi: activeOutgoingRequest.payer?.upiId,
        payerMessage: activeOutgoingRequest.payerMessage,
        requesterNote: activeOutgoingRequest.requesterNote,
        txHash: activeOutgoingRequest.txHash,
        blockIndex: activeOutgoingRequest.blockIndex,
      });
      setStage('success');
    } else if (activeOutgoingRequest.status === 'REJECTED') {
      setReceipt({
        kind: 'REJECTED',
        amountPaise: activeOutgoingRequest.amountPaise,
        merchantName: activeOutgoingRequest.merchant?.name,
        merchantUpi: activeOutgoingRequest.merchant?.upiId,
        rejectedByName: activeOutgoingRequest.payer?.name,
        rejectedByUpi: activeOutgoingRequest.payer?.upiId,
        rejectionReason: activeOutgoingRequest.rejectionReason,
      });
      setStage('rejected');
    }
  }, [activeOutgoingRequest]);

  useEffect(() => {
    if (!selectedPeerId && acceptedConnections?.length > 0) {
      setSelectedPeerId(acceptedConnections[0].peer.id);
    }
  }, [acceptedConnections, selectedPeerId]);

  const merchant = verifiedQr?.merchant || activeOutgoingRequest?.merchant;
  const numericAmount = Number(amount);
  const isAmountValid = Number.isFinite(numericAmount) && numericAmount >= 1 && numericAmount <= 100000;

  async function handleDirectPay(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/payments/direct', {
        method: 'POST',
        body: JSON.stringify({
          qrPayload: verifiedQr?.rawQrPayload,
          merchantId: merchant?.id,
          amountRupees: numericAmount,
          note,
          pin,
        }),
      });
      setReceipt({
        kind: 'DIRECT_PAY',
        amountPaise: res.transaction.amountPaise,
        merchantName: res.merchant.businessName,
        merchantUpi: res.merchant.upiId,
        paidByName: res.user.name,
        paidByUpi: res.user.upiId,
        requesterNote: note,
        txHash: res.transaction.txHash,
        blockIndex: res.block.blockIndex,
      });
      setStage('success');
      onPaymentComplete(res.user);
    } catch (err) {
      setError(err.message || 'Payment failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleForwardRequest(e) {
    e.preventDefault();
    if (!selectedPeerId) {
      setError('Select a mutually connected trusted user first');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/payments/forward', {
        method: 'POST',
        body: JSON.stringify({
          qrPayload: verifiedQr?.rawQrPayload,
          merchantId: merchant?.id,
          payerId: selectedPeerId,
          amountRupees: numericAmount,
          note,
        }),
      });
      onForwardCreated(res.request);
      setStage('waiting');
    } catch (err) {
      setError(err.message || 'Could not forward request');
    } finally {
      setLoading(false);
    }
  }

  async function handleCancelWaiting() {
    if (!activeOutgoingRequest) return;
    setLoading(true);
    try {
      await apiFetch(`/api/payments/requests/${activeOutgoingRequest.id}/cancel`, {
        method: 'POST',
      });
      onClearOutgoing();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Top Bar */}
        <div className="bg-gradient-to-r from-[#5f259f] via-purple-700 to-indigo-700 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {stage === 'pin' || stage === 'forward' ? (
              <button
                onClick={() => {
                  setError('');
                  setStage('choose');
                }}
                className="p-1.5 rounded-full hover:bg-white/15"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : null}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300 uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified Merchant QR
              </div>
              <h3 className="font-bold text-base truncate">
                {merchant?.businessName || merchant?.name || 'Merchant'}
              </h3>
              <p className="text-xs text-purple-100 truncate">{merchant?.upiId}</p>
            </div>
          </div>
          <button
            onClick={() => {
              if (stage === 'success' || stage === 'rejected') {
                onClearOutgoing();
              }
              onClose();
            }}
            className="p-2 rounded-full hover:bg-white/15"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              {error}
            </div>
          )}

          {/* STAGE 1: Enter Amount & Choose Pay Myself vs Forward */}
          {stage === 'choose' && (
            <div className="space-y-5">
              <div className="bg-slate-50 border border-slate-200 rounded-3xl p-5 text-center">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                  Enter Amount
                </p>
                <div className="flex items-center justify-center gap-1">
                  <span className="text-3xl font-bold text-slate-400">₹</span>
                  <input
                    type="number"
                    min="1"
                    max="100000"
                    step="1"
                    autoFocus
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-40 text-center text-4xl font-extrabold text-slate-900 bg-transparent focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap justify-center gap-2 mt-4">
                  {[50, 100, 250, 500, 1000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmount(String(preset))}
                      className="px-3 py-1 rounded-full text-xs font-semibold bg-white border border-slate-200 hover:border-[#5f259f] hover:text-[#5f259f] transition"
                    >
                      + ₹{preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Payment Note (visible to merchant or trusted payer)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Evening tea & snacks at shop"
                  className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                />
              </div>

              {/* Two Core Options */}
              <div className="space-y-2.5 pt-1">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Choose Payment Option
                </p>

                <button
                  type="button"
                  disabled={!isAmountValid}
                  onClick={() => {
                    setError('');
                    setStage('pin');
                    setPin('');
                  }}
                  className="w-full flex items-center justify-between p-4 rounded-2xl bg-gradient-to-r from-[#5f259f] to-indigo-700 text-white shadow-lg shadow-purple-500/20 hover:opacity-95 disabled:opacity-40 transition text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-white/15">
                      <Wallet className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-bold text-sm">Pay By Myself</p>
                      <p className="text-xs text-purple-100">
                        Wallet Balance: {formatINR(user.balancePaise)}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold bg-white/20 px-3 py-1.5 rounded-xl">
                    {isAmountValid ? formatINR(numericAmount * 100) : 'Pay Now'}
                  </span>
                </button>

                {(!merchant?.role || merchant.role === 'merchant') && (
                  <button
                    type="button"
                    disabled={!isAmountValid}
                    onClick={() => {
                      setError('');
                      setStage('forward');
                    }}
                    className="w-full flex items-center justify-between p-4 rounded-2xl border-2 border-purple-200 bg-purple-50/70 hover:bg-purple-50 hover:border-[#5f259f] disabled:opacity-40 transition text-left"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 rounded-xl bg-purple-200/70 text-[#5f259f]">
                        <Forward className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-bold text-sm text-slate-900">
                          Forward to Trusted User
                        </p>
                        <p className="text-xs text-slate-600">
                          {acceptedConnections.length > 0
                            ? `${acceptedConnections.length} mutually accepted connection${acceptedConnections.length > 1 ? 's' : ''} ready`
                            : 'Requires mutual payment-sharing acceptance'}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#5f259f] bg-white px-3 py-1.5 rounded-xl border border-purple-200">
                      Request
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STAGE 2A: Pay Myself PIN */}
          {stage === 'pin' && (
            <form onSubmit={handleDirectPay} className="space-y-5">
              <div className="bg-purple-50 border border-purple-100 rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-slate-500">Paying {merchant?.businessName}</p>
                  <p className="text-2xl font-extrabold text-slate-900">
                    {formatINR(numericAmount * 100)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full">
                    <Lock className="w-3 h-3" /> Ed25519 Signed
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 text-center">
                  Enter Your 4 or 6 Digit UPI PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full text-center tracking-[0.6em] text-2xl font-bold py-3.5 rounded-2xl border-2 border-slate-200 focus:border-[#5f259f] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading || pin.length < 4}
                className="w-full py-3.5 rounded-2xl bg-[#5f259f] hover:bg-purple-800 text-white font-bold text-sm shadow-lg shadow-purple-500/25 disabled:opacity-50 transition"
              >
                {loading ? 'Signing & Mining Block...' : `Confirm & Pay ${formatINR(numericAmount * 100)}`}
              </button>
            </form>
          )}

          {/* STAGE 2B: Forward to Mutually Connected Trusted User */}
          {stage === 'forward' && (
            <form onSubmit={handleForwardRequest} className="space-y-4">
              <div className="bg-indigo-50 border border-indigo-100 rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-indigo-700 font-semibold">Forwarding Merchant Bill</p>
                  <p className="text-xl font-extrabold text-slate-900">
                    {formatINR(numericAmount * 100)} → {merchant?.businessName}
                  </p>
                </div>
                <Sparkles className="w-5 h-5 text-indigo-600" />
              </div>

              {acceptedConnections.length === 0 ? (
                <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-3">
                  <Users className="w-9 h-9 text-amber-600 mx-auto" />
                  <div>
                    <p className="font-bold text-sm text-slate-900">
                      No Mutually Accepted Trusted Users Yet
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      For utmost security, you can only forward payments to users who have mutually accepted payment sharing with you.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenTrustedCircle();
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
                  >
                    Connect Trusted Users Now
                  </button>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Select Mutually Trusted Contact
                    </label>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {acceptedConnections.map((conn) => {
                        const selected = selectedPeerId === conn.peer.id;
                        return (
                          <button
                            key={conn.id}
                            type="button"
                            onClick={() => setSelectedPeerId(conn.peer.id)}
                            className={`w-full flex items-center justify-between p-3 rounded-2xl border-2 transition text-left ${
                              selected
                                ? 'border-[#5f259f] bg-purple-50'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className="w-10 h-10 rounded-full text-white font-bold flex items-center justify-center text-sm shrink-0"
                                style={{ backgroundColor: conn.peer.avatarColor }}
                              >
                                {conn.peer.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                                  {conn.peer.name}
                                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                                </p>
                                <p className="text-xs text-slate-500 truncate">
                                  {conn.peer.upiId} • Limit {formatINR(conn.maxDelegatePaise)}
                                </p>
                              </div>
                            </div>
                            <div
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                                selected ? 'border-[#5f259f] bg-[#5f259f]' : 'border-slate-300'
                              }`}
                            >
                              {selected && <div className="w-2 h-2 rounded-full bg-white" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Add Note for Trusted Contact
                    </label>
                    <textarea
                      rows={2}
                      maxLength={160}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="e.g. At Chai House counter, please cover this bill!"
                      className="w-full rounded-2xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading || !selectedPeerId}
                    className="w-full py-3.5 rounded-2xl bg-[#5f259f] hover:bg-purple-800 text-white font-bold text-sm shadow-lg shadow-purple-500/25 flex items-center justify-center gap-2 disabled:opacity-50 transition"
                  >
                    <Send className="w-4 h-4" />
                    {loading ? 'Sending Live Request...' : `Forward ${formatINR(numericAmount * 100)} Request`}
                  </button>
                </>
              )}
            </form>
          )}

          {/* STAGE 3: Waiting in Real Time at Merchant Shop */}
          {stage === 'waiting' && activeOutgoingRequest && (
            <div className="py-6 text-center space-y-5">
              <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-purple-400/30 animate-pulse-ring" />
                <div className="relative w-20 h-20 rounded-full bg-gradient-to-br from-[#5f259f] to-indigo-600 text-white flex items-center justify-center shadow-lg">
                  <Forward className="w-9 h-9" />
                </div>
              </div>

              <div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 mb-2">
                  Live Request Sent • Waiting at Shop
                </span>
                <h4 className="text-xl font-extrabold text-slate-900">
                  {formatINR(activeOutgoingRequest.amountPaise)}
                </h4>
                <p className="text-sm text-slate-600 mt-1">
                  Waiting for <span className="font-bold text-slate-900">{activeOutgoingRequest.payer?.name}</span> ({activeOutgoingRequest.payer?.upiId}) to approve or decline...
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Merchant</span>
                  <span className="font-bold text-slate-900">{activeOutgoingRequest.merchant?.name}</span>
                </div>
                {activeOutgoingRequest.requesterNote && (
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500 shrink-0">Your Note</span>
                    <span className="font-medium text-slate-800 text-right">
                      “{activeOutgoingRequest.requesterNote}”
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleCancelWaiting}
                className="px-5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
              >
                Cancel Request
              </button>
            </div>
          )}

          {/* STAGE 4A: GREEN TICK — PAYMENT DONE */}
          {stage === 'success' && receipt && (
            <div className="py-4 text-center space-y-5">
              <div className="w-24 h-24 mx-auto rounded-full bg-emerald-50 flex items-center justify-center animate-pop">
                <svg className="w-20 h-20" viewBox="0 0 64 64">
                  <circle cx="32" cy="32" r="28" fill="#10b981" />
                  <path
                    d="M20 33 L28 41 L45 24"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="tick-path"
                  />
                </svg>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-600">
                  Payment Done & Recorded on Blockchain
                </p>
                <h3 className="text-3xl font-extrabold text-slate-900 mt-1">
                  {formatINR(receipt.amountPaise)}
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  Paid to <span className="font-bold text-slate-900">{receipt.merchantName}</span>
                  {receipt.kind === 'DELEGATED_PAY' && (
                    <> by <span className="font-bold text-emerald-700">{receipt.paidByName}</span></>
                  )}
                </p>
              </div>

              {receipt.payerMessage && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 text-left flex items-start gap-2.5">
                  <MessageSquareText className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[11px] font-bold uppercase text-emerald-700">
                      Message from {receipt.paidByName}
                    </p>
                    <p className="text-sm font-medium text-emerald-950">“{receipt.payerMessage}”</p>
                  </div>
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Blockchain Block</span>
                  <span className="font-bold text-slate-900">#{receipt.blockIndex}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">SHA-256 Tx Hash</span>
                  <span className="font-mono text-slate-800 break-all text-right">
                    {shortHash(receipt.txHash, 12, 10)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Security</span>
                  <span className="font-semibold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ed25519 Signed & Sealed
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClearOutgoing();
                  onClose();
                }}
                className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition"
              >
                Done
              </button>
            </div>
          )}

          {/* STAGE 4B: RED CROSS — PAYMENT REJECTED WITH REASON */}
          {stage === 'rejected' && receipt && (
            <div className="py-4 text-center space-y-5">
              <div className="w-24 h-24 mx-auto rounded-full bg-red-50 flex items-center justify-center animate-pop">
                <svg className="w-20 h-20" viewBox="0 0 64 64">
                  <circle cx="32" cy="32" r="28" fill="#ef4444" />
                  <path
                    d="M22 22 L42 42"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="5"
                    strokeLinecap="round"
                    className="cross-path-1"
                  />
                  <path
                    d="M42 22 L22 42"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="5"
                    strokeLinecap="round"
                    className="cross-path-2"
                  />
                </svg>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-red-600">
                  Payment Request Rejected
                </p>
                <h3 className="text-2xl font-extrabold text-slate-900 mt-1">
                  {formatINR(receipt.amountPaise)}
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  <span className="font-bold text-slate-900">{receipt.rejectedByName}</span> declined to pay at {receipt.merchantName}
                </p>
              </div>

              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-left flex items-start gap-2.5">
                <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-[11px] font-bold uppercase text-red-700">Rejection Reason</p>
                  <p className="text-sm font-semibold text-red-950 mt-0.5">
                    “{receipt.rejectionReason || 'Declined by trusted contact'}”
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearOutgoing();
                    setAmount(String(receipt.amountPaise / 100));
                    setPin('');
                    setStage('pin');
                  }}
                  className="py-3 rounded-2xl bg-[#5f259f] text-white font-bold text-xs hover:bg-purple-800 transition"
                >
                  Pay Myself Instead
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearOutgoing();
                    setAmount(String(receipt.amountPaise / 100));
                    setStage('forward');
                  }}
                  className="py-3 rounded-2xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50 transition"
                >
                  Try Another Contact
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
