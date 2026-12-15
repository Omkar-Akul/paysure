import { useEffect, useState } from 'react';
import {
  Blocks,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Hash,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, formatINR, formatTime, shortHash } from '../lib/api';

export default function BlockchainExplorer() {
  const [blocks, setBlocks] = useState([]);
  const [events, setEvents] = useState([]);
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [expandedBlock, setExpandedBlock] = useState(null);

  async function loadExplorer() {
    try {
      const [bRes, eRes] = await Promise.all([
        apiFetch('/api/blockchain/blocks'),
        apiFetch('/api/security/events'),
      ]);
      setBlocks(bRes.blocks || []);
      setEvents(eRes.events || []);
    } catch {
      // ignore
    }
  }

  async function runChainVerify() {
    setVerifying(true);
    try {
      const res = await apiFetch('/api/blockchain/verify');
      setVerification(res);
    } catch {
      // ignore
    } finally {
      setVerifying(false);
    }
  }

  useEffect(() => {
    loadExplorer();
    runChainVerify();
  }, []);

  return (
    <div className="space-y-6">
      {/* Integrity Verification Banner */}
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-3 rounded-2xl shrink-0 ${
                verification?.valid
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {verification?.valid ? (
                <ShieldCheck className="w-7 h-7" />
              ) : (
                <ShieldAlert className="w-7 h-7" />
              )}
            </div>
            <div>
              <h2 className="font-extrabold text-lg">
                PaySure SHA-256 & Ed25519 Blockchain Ledger
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Every transaction is SHA-256 hashed, Ed25519 signed, Merkle-rooted, and chained to the previous block with Proof-of-Integrity mining.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={verifying}
            onClick={() => {
              loadExplorer();
              runChainVerify();
            }}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 transition"
          >
            <RefreshCw className={`w-4 h-4 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Verifying Chain...' : 'Verify Full Chain'}
          </button>
        </div>

        {verification && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800 text-xs">
            <div className="bg-slate-800/70 rounded-2xl p-3">
              <p className="text-slate-400">Integrity Status</p>
              <p className={`font-extrabold mt-0.5 ${verification.valid ? 'text-emerald-400' : 'text-red-400'}`}>
                {verification.valid ? '100% TAMPER-FREE' : `BROKEN AT #${verification.brokenAtBlock}`}
              </p>
            </div>
            <div className="bg-slate-800/70 rounded-2xl p-3">
              <p className="text-slate-400">Total Blocks</p>
              <p className="font-extrabold text-white mt-0.5">{verification.totalBlocks}</p>
            </div>
            <div className="bg-slate-800/70 rounded-2xl p-3">
              <p className="text-slate-400">Signed Transactions</p>
              <p className="font-extrabold text-white mt-0.5">{verification.totalTransactions}</p>
            </div>
            <div className="bg-slate-800/70 rounded-2xl p-3">
              <p className="text-slate-400">Head Block Hash</p>
              <p className="font-mono text-emerald-300 mt-0.5 truncate">
                {shortHash(verification.headHash, 10, 6)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Blocks List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Blocks className="w-4 h-4 text-[#5f259f]" />
            Mined Ledger Blocks
          </h3>
          {blocks.map((b) => {
            const isOpen = expandedBlock === b.blockIndex;
            const check = verification?.checks?.find((c) => c.blockIndex === b.blockIndex);
            return (
              <div
                key={b.blockIndex}
                className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedBlock(isOpen ? null : b.blockIndex)}
                  className="w-full p-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-purple-100 text-[#5f259f] font-extrabold text-sm flex items-center justify-center shrink-0">
                      #{b.blockIndex}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900">
                          {b.blockIndex === 0 ? 'Genesis Anchor Block' : `Block #${b.blockIndex}`}
                        </span>
                        <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          {check?.valid !== false ? 'Verified' : 'Error'}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {b.txCount} tx{b.txCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-500 truncate mt-0.5">
                        Hash: {shortHash(b.blockHash, 14, 10)} • Nonce: {b.nonce}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs text-slate-400">
                    <span className="hidden sm:inline">{formatTime(b.timestamp)}</span>
                    {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50/70 space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                      <div className="bg-white p-2.5 rounded-xl border border-slate-200 break-all">
                        <span className="text-slate-400 block font-sans font-bold uppercase text-[10px]">
                          Block Hash (PoI 00...)
                        </span>
                        {b.blockHash}
                      </div>
                      <div className="bg-white p-2.5 rounded-xl border border-slate-200 break-all">
                        <span className="text-slate-400 block font-sans font-bold uppercase text-[10px]">
                          Previous Block Hash
                        </span>
                        {b.prevHash}
                      </div>
                      <div className="bg-white p-2.5 rounded-xl border border-slate-200 break-all">
                        <span className="text-slate-400 block font-sans font-bold uppercase text-[10px]">
                          Merkle Root
                        </span>
                        {b.merkleRoot}
                      </div>
                      <div className="bg-white p-2.5 rounded-xl border border-slate-200 break-all">
                        <span className="text-slate-400 block font-sans font-bold uppercase text-[10px]">
                          Authority Ed25519 Signature
                        </span>
                        {shortHash(b.validatorSignature, 22, 16)}
                      </div>
                    </div>

                    {b.transactions.length > 0 && (
                      <div className="space-y-2">
                        <p className="font-bold text-slate-600 uppercase text-[10px]">
                          Included Transactions
                        </p>
                        {b.transactions.map((t) => (
                          <div
                            key={t.id}
                            className="bg-white p-3 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2 py-0.5 rounded-md bg-purple-100 text-[#5f259f] font-bold text-[10px]">
                                  {t.type}
                                </span>
                                <span className="font-bold text-slate-900">
                                  {t.fromUpi} → {t.toUpi}
                                </span>
                                {t.type === 'DELEGATED_PAY' && (
                                  <span className="text-[10px] text-indigo-700 font-semibold">
                                    (Initiated by {t.initiatedByUpi})
                                  </span>
                                )}
                              </div>
                              <p className="font-mono text-[10px] text-slate-500 truncate">
                                TxHash: {t.txHash}
                              </p>
                            </div>
                            <span className="font-extrabold text-slate-900 shrink-0">
                              {formatINR(t.amountPaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Security Audit Log */}
        <div className="lg:col-span-4 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-600" />
            Security Audit Stream
          </h3>
          <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3 max-h-[540px] overflow-y-auto">
            {events.map((ev) => (
              <div key={ev.id} className="pb-3 border-b border-slate-100 last:border-none last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {ev.event_type}
                  </span>
                  <span className="text-[10px] text-slate-400">{formatTime(ev.created_at)}</span>
                </div>
                <p className="text-xs text-slate-700 mt-1">{ev.detail}</p>
                {ev.hash_ref && (
                  <p className="text-[10px] font-mono text-purple-600 mt-0.5 flex items-center gap-1">
                    <Hash className="w-3 h-3" /> {shortHash(ev.hash_ref)}
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="bg-purple-50 border border-purple-200 rounded-3xl p-4 text-xs text-purple-950 space-y-1.5">
            <p className="font-extrabold flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-[#5f259f]" /> Cryptographic Stack
            </p>
            <ul className="space-y-1 text-purple-800">
              <li>• Passwords & UPI PINs: Salted <code>scrypt</code> + 5-try lockout</li>
              <li>• Transactions: Canonical SHA-256 + Ed25519 Signatures</li>
              <li>• Blocks: Binary Merkle Tree + PoI Nonce + Authority Sig</li>
              <li>• QR Codes: HMAC-SHA256 Tamper Detection</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
