import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

export default function MyQrModal({ open, user, onClose }) {
  const [qrUrl, setQrUrl] = useState('');
  const [payload, setPayload] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    apiFetch('/api/qr/my-qr')
      .then(async (res) => {
        setPayload(res.payload);
        const url = await QRCode.toDataURL(res.payload, {
          width: 320,
          margin: 2,
          color: { dark: '#1e1b4b', light: '#ffffff' },
        });
        setQrUrl(url);
      })
      .catch(() => {});
  }, [open, user?.id]);

  if (!open || !user) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden animate-pop">
        <div className="bg-gradient-to-r from-[#5f259f] to-indigo-700 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/15">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-extrabold text-base">My PaySure QR Code</h2>
              <p className="text-[11px] text-purple-100 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                Anyone can scan this to pay you
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/15"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 flex flex-col items-center text-center space-y-4">
          <div className="flex items-center gap-2.5">
            <div
              className="w-10 h-10 rounded-full text-white font-bold flex items-center justify-center text-sm"
              style={{ backgroundColor: user.avatarColor }}
            >
              {(user.businessName || user.name).slice(0, 2).toUpperCase()}
            </div>
            <div className="text-left">
              <p className="font-extrabold text-sm text-slate-900">
                {user.businessName || user.name}
              </p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(user.upiId);
                  setCopiedUpi(true);
                  setTimeout(() => setCopiedUpi(false), 1500);
                }}
                className="text-xs font-semibold text-[#5f259f] flex items-center gap-1 hover:underline"
              >
                {user.upiId}
                {copiedUpi ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-purple-50/70 border-2 border-purple-100">
            {qrUrl ? (
              <img
                src={qrUrl}
                alt="My Personal PaySure QR"
                className="w-60 h-60 rounded-2xl bg-white"
              />
            ) : (
              <div className="w-60 h-60 flex items-center justify-center text-slate-400">
                <QrCode className="w-12 h-12 animate-pulse" />
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-500">
            Cryptographically signed QR — protects against tampering when scanned.
          </p>

          <div className="w-full grid grid-cols-2 gap-2.5">
            <a
              href={qrUrl}
              download={`${user.upiId.split('@')[0]}-paysure-qr.png`}
              className="py-2.5 rounded-xl bg-[#5f259f] hover:bg-purple-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              <Download className="w-4 h-4" /> Save QR PNG
            </a>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(payload);
                setCopiedLink(true);
                setTimeout(() => setCopiedLink(false), 1600);
              }}
              className="py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5 transition"
            >
              {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              {copiedLink ? 'Copied!' : 'Copy QR Link'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
