import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  Download,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Store,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, formatINR, formatTime, shortHash } from '../lib/api';

export default function MerchantPortal({ user, transactions, liveIncomingAlert }) {
  const [billAmount, setBillAmount] = useState('');
  const [orderId, setOrderId] = useState('');
  const [qrPayload, setQrPayload] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [generating, setGenerating] = useState(false);

  async function generateQr(amountRupees = billAmount, ord = orderId) {
    setGenerating(true);
    try {
      const res = await apiFetch('/api/merchant/qr', {
        method: 'POST',
        body: JSON.stringify({
          amountRupees: amountRupees ? Number(amountRupees) : null,
          orderId: ord || null,
        }),
      });
      setQrPayload(res.payload);
      const url = await QRCode.toDataURL(res.payload, {
        width: 320,
        margin: 2,
        color: { dark: '#1e1b4b', light: '#ffffff' },
      });
      setQrDataUrl(url);
    } catch {
      // ignore
    } finally {
      setGenerating(false);
    }
  }

  useEffect(() => {
    generateQr('', '');
  }, [user.id]);

  function copyPayload() {
    navigator.clipboard.writeText(qrPayload);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const receivedTxs = transactions.filter(
    (t) => t.to?.id === user.id && (t.type === 'DIRECT_PAY' || t.type === 'DELEGATED_PAY')
  );

  return (
    <div className="space-y-6">
      {liveIncomingAlert && (
        <div className="bg-emerald-600 text-white rounded-3xl p-4 shadow-lg flex items-center justify-between gap-3 animate-pop">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-7 h-7 shrink-0" />
            <div>
              <p className="text-xs font-bold uppercase text-emerald-100">
                Instant Payment Received • Block #{liveIncomingAlert.blockIndex}
              </p>
              <p className="font-extrabold text-base">
                {formatINR(liveIncomingAlert.amountPaise)} from {liveIncomingAlert.fromName}
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] bg-white/15 px-2.5 py-1 rounded-xl hidden sm:inline">
            {shortHash(liveIncomingAlert.txHash)}
          </span>
        </div>
      )}

      {/* Merchant Summary & QR Generator Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Merchant QR Standee */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-[#5f259f] to-indigo-700 text-white px-5 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Store className="w-5 h-5" />
              <div>
                <h2 className="font-extrabold text-base">
                  {user.businessName || user.name}
                </h2>
                <p className="text-xs text-purple-100">{user.upiId}</p>
              </div>
            </div>
            <span className="text-[11px] font-bold bg-emerald-400/20 text-emerald-200 px-2.5 py-1 rounded-full flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Signed QR
            </span>
          </div>

          <div className="p-5 flex flex-col items-center text-center space-y-4">
            <div className="p-4 rounded-3xl bg-purple-50/70 border-2 border-purple-100">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Merchant Signed PaySure QR"
                  className="w-56 h-56 rounded-xl bg-white"
                />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center text-slate-400">
                  <QrCode className="w-12 h-12 animate-pulse" />
                </div>
              )}
            </div>

            <div className="w-full space-y-2.5 text-left">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Optional Dynamic Bill QR
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min="1"
                  value={billAmount}
                  onChange={(e) => setBillAmount(e.target.value)}
                  placeholder="Amount ₹ (Optional)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                />
                <input
                  type="text"
                  value={orderId}
                  onChange={(e) => setOrderId(e.target.value)}
                  placeholder="Order ID (Optional)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                />
              </div>
              <button
                type="button"
                disabled={generating}
                onClick={() => generateQr(billAmount, orderId)}
                className="w-full py-2.5 rounded-xl bg-[#5f259f] hover:bg-purple-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                Generate Signed QR
              </button>
            </div>

            <div className="w-full grid grid-cols-2 gap-2 pt-1">
              <a
                href={qrDataUrl}
                download={`${user.upiId.split('@')[0]}-paysure-qr.png`}
                className="py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Save QR PNG
              </a>
              <button
                type="button"
                onClick={copyPayload}
                className="py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy QR Link'}
              </button>
            </div>
          </div>
        </div>

        {/* Right: Merchant Settlement Ledger */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Merchant Balance
              </p>
              <p className="text-3xl font-extrabold text-slate-900 mt-1">
                {formatINR(user.balancePaise)}
              </p>
              <p className="text-xs text-emerald-600 font-semibold mt-1 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" /> Instant Blockchain Settlement
              </p>
            </div>
            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Customer Payments
              </p>
              <p className="text-3xl font-extrabold text-slate-900 mt-1">
                {receivedTxs.length}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Direct & Trusted-Forward Receipts
              </p>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h3 className="font-extrabold text-sm text-slate-900">
              Recent Customer Settlements
            </h3>
            {receivedTxs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No customer payments received yet. Have a user scan your QR above!
              </p>
            ) : (
              <div className="space-y-2.5">
                {receivedTxs.map((tx) => (
                  <div
                    key={tx.id}
                    className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">
                          {tx.from.name}
                        </span>
                        {tx.type === 'DELEGATED_PAY' && (
                          <span className="text-[10px] font-bold bg-purple-100 text-[#5f259f] px-2 py-0.5 rounded-full">
                            Paid for {tx.initiatedBy.name}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {tx.from.upiId} • {formatTime(tx.createdAt)}
                      </p>
                      {tx.note && (
                        <p className="text-xs text-slate-700 mt-1">Note: “{tx.note}”</p>
                      )}
                      <p className="text-[11px] text-emerald-700 font-medium mt-1 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> Verified Settlement
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-base font-extrabold text-emerald-600">
                        +{formatINR(tx.amountPaise)}
                      </p>
                      <span className="text-[10px] font-semibold text-emerald-700">
                        Verified
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
