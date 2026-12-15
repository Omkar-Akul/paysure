import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  KeyRound,
  Landmark,
  Laptop,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatTime } from '../lib/api';
import BlockchainExplorer from './BlockchainExplorer';

export default function SecurityProfileView({ user, onUserUpdated }) {
  const [myQrUrl, setMyQrUrl] = useState('');
  const [myQrPayload, setMyQrPayload] = useState('');
  const [copiedQr, setCopiedQr] = useState(false);

  // Bank Linking
  const [bankName, setBankName] = useState('');
  const [holderName, setHolderName] = useState(user.name);
  const [ifsc, setIfsc] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankBusy, setBankBusy] = useState(false);

  // 2FA TOTP
  const [totpSetup, setTotpSetup] = useState(null);
  const [totpQrUrl, setTotpQrUrl] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpPin, setTotpPin] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);

  // Change PIN
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  // Limits
  const [perTxLimit, setPerTxLimit] = useState(String((user.perTxLimitPaise || 5000000) / 100));
  const [dailyLimit, setDailyLimit] = useState(String((user.dailyLimitPaise || 10000000) / 100));
  const [limitPin, setLimitPin] = useState('');
  const [limitBusy, setLimitBusy] = useState(false);

  // Sessions & Tamper-proof Audit
  const [sessions, setSessions] = useState([]);
  const [auditReport, setAuditReport] = useState(null);
  const [auditing, setAuditing] = useState(false);
  const [showTechProof, setShowTechProof] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  async function runIntegrityAudit() {
    setAuditing(true);
    try {
      const res = await apiFetch('/api/blockchain/verify');
      setAuditReport(res);
    } catch {
      // ignore
    } finally {
      setAuditing(false);
    }
  }

  async function loadExtras() {
    try {
      const [qrRes, sesRes, verifyRes] = await Promise.all([
        apiFetch('/api/qr/my-qr'),
        apiFetch('/api/auth/sessions'),
        apiFetch('/api/blockchain/verify'),
      ]);
      setMyQrPayload(qrRes.payload);
      const dataUrl = await QRCode.toDataURL(qrRes.payload, {
        width: 240,
        margin: 2,
        color: { dark: '#1e1b4b', light: '#ffffff' },
      });
      setMyQrUrl(dataUrl);
      setSessions(sesRes.sessions || []);
      setAuditReport(verifyRes);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadExtras();
  }, [user.id]);

  function showMsg(type, text) {
    setFeedback({ type, text });
  }

  async function handleLinkBank(e) {
    e.preventDefault();
    setBankBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/banks/link', {
        method: 'POST',
        body: JSON.stringify({ bankName, holderName, ifsc, accountNumber }),
      });
      onUserUpdated(res.user);
      setBankName('');
      setIfsc('');
      setAccountNumber('');
      showMsg('ok', 'Bank account linked and hashed securely.');
    } catch (err) {
      showMsg('err', err.message);
    } finally {
      setBankBusy(false);
    }
  }

  async function handleUnlinkBank(id) {
    try {
      const res = await apiFetch(`/api/banks/${id}`, { method: 'DELETE' });
      onUserUpdated(res.user);
      showMsg('ok', 'Bank account unlinked.');
    } catch (err) {
      showMsg('err', err.message);
    }
  }

  async function startTotpSetup() {
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/security/totp/setup', { method: 'POST' });
      setTotpSetup(res);
      const url = await QRCode.toDataURL(res.otpauthUri, { width: 200, margin: 1 });
      setTotpQrUrl(url);
    } catch (err) {
      showMsg('err', err.message);
    }
  }

  async function confirmEnableTotp(e) {
    e.preventDefault();
    setTotpBusy(true);
    try {
      const res = await apiFetch('/api/security/totp/enable', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode, pin: totpPin }),
      });
      onUserUpdated(res.user);
      setTotpSetup(null);
      setTotpCode('');
      setTotpPin('');
      showMsg('ok', 'Google Authenticator 2FA enabled on your account!');
    } catch (err) {
      showMsg('err', err.message);
    } finally {
      setTotpBusy(false);
    }
  }

  async function disableTotp(e) {
    e.preventDefault();
    setTotpBusy(true);
    try {
      const res = await apiFetch('/api/security/totp/disable', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode, pin: totpPin }),
      });
      onUserUpdated(res.user);
      setTotpCode('');
      setTotpPin('');
      showMsg('ok', '2FA disabled.');
    } catch (err) {
      showMsg('err', err.message);
    } finally {
      setTotpBusy(false);
    }
  }

  async function handleChangePin(e) {
    e.preventDefault();
    setPinBusy(true);
    try {
      await apiFetch('/api/security/change-pin', {
        method: 'POST',
        body: JSON.stringify({ currentPin, newPin }),
      });
      setCurrentPin('');
      setNewPin('');
      showMsg('ok', 'UPI PIN updated and re-hashed with scrypt.');
    } catch (err) {
      showMsg('err', err.message);
    } finally {
      setPinBusy(false);
    }
  }

  async function handleUpdateLimits(e) {
    e.preventDefault();
    setLimitBusy(true);
    try {
      const res = await apiFetch('/api/security/limits', {
        method: 'POST',
        body: JSON.stringify({
          perTxLimitRupees: Number(perTxLimit),
          dailyLimitRupees: Number(dailyLimit),
          pin: limitPin,
        }),
      });
      onUserUpdated(res.user);
      setLimitPin('');
      showMsg('ok', 'Spending limits updated.');
    } catch (err) {
      showMsg('err', err.message);
    } finally {
      setLimitBusy(false);
    }
  }

  async function revokeSession(id) {
    await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    loadExtras();
  }

  return (
    <div className="space-y-6">
      {feedback.text && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-bold border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Personal UPI QR + Linked Bank Accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-4 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm flex flex-col items-center text-center space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#5f259f]">
            <QrCode className="w-4 h-4" /> My Signed Receive QR
          </div>
          {myQrUrl && (
            <img src={myQrUrl} alt="My PaySure UPI QR" className="w-44 h-44 rounded-2xl border border-slate-100 p-2" />
          )}
          <div>
            <p className="font-extrabold text-sm text-slate-900">{user.name}</p>
            <p className="text-xs text-slate-500">{user.upiId}</p>
            <p className="text-[11px] text-slate-400">{user.email}</p>
          </div>
          <div className="w-full grid grid-cols-2 gap-2 pt-1">
            <a
              href={myQrUrl}
              download={`${user.upiId.split('@')[0]}-qr.png`}
              className="py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 flex items-center justify-center gap-1 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> PNG
            </a>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(myQrPayload);
                setCopiedQr(true);
                setTimeout(() => setCopiedQr(false), 1600);
              }}
              className="py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 flex items-center justify-center gap-1 hover:bg-slate-50"
            >
              <Copy className="w-3.5 h-3.5" /> {copiedQr ? 'Copied' : 'Link'}
            </button>
          </div>
        </section>

        <section className="lg:col-span-8 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#5f259f]" />
              Linked Bank Accounts ({user.bankAccounts?.length || 0})
            </h3>
          </div>

          {(user.bankAccounts || []).length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {user.bankAccounts.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/40 flex items-center justify-between"
                >
                  <div>
                    <p className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-emerald-700" />
                      {b.bankName}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      A/C ••••{b.accountLast4} • IFSC {b.ifsc}
                    </p>
                  </div>
                  <button
                    onClick={() => handleUnlinkBank(b.id)}
                    className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50"
                    title="Unlink bank"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleLinkBank} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
            <input
              type="text"
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Bank Name (e.g. HDFC Bank, SBI)"
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
            />
            <input
              type="text"
              required
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="Account Holder Name"
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
            />
            <input
              type="text"
              required
              maxLength={11}
              value={ifsc}
              onChange={(e) => setIfsc(e.target.value.toUpperCase())}
              placeholder="IFSC Code (e.g. HDFC0001234)"
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
            />
            <input
              type="text"
              inputMode="numeric"
              required
              maxLength={18}
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
              placeholder="Account Number (9-18 digits)"
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
            />
            <button
              type="submit"
              disabled={bankBusy}
              className="sm:col-span-2 py-2.5 rounded-xl bg-[#5f259f] hover:bg-purple-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {bankBusy ? 'Linking Bank...' : 'Link Bank Account Securely'}
            </button>
          </form>
        </section>
      </div>

      {/* 2FA, Change PIN, and Spend Limits */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* TOTP 2FA */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#5f259f]" />
              Authenticator 2FA
            </h3>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                user.totpEnabled
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {user.totpEnabled ? 'Active' : 'Off'}
            </span>
          </div>

          {!user.totpEnabled && !totpSetup && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Protect logins with a time-based 6-digit code via Google Authenticator or Authy.
              </p>
              <button
                type="button"
                onClick={startTotpSetup}
                className="w-full py-2.5 rounded-xl bg-[#5f259f] text-white text-xs font-bold"
              >
                Enable 2FA
              </button>
            </div>
          )}

          {!user.totpEnabled && totpSetup && (
            <form onSubmit={confirmEnableTotp} className="space-y-2.5">
              {totpQrUrl && (
                <img src={totpQrUrl} alt="2FA QR" className="w-36 h-36 mx-auto rounded-xl border" />
              )}
              <p className="text-[10px] font-mono text-center bg-slate-100 p-2 rounded-xl break-all">
                Secret: {totpSetup.secret}
              </p>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit Authenticator code"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-center font-bold"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpPin}
                onChange={(e) => setTotpPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Confirm UPI PIN"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-center font-bold"
              />
              <button
                type="submit"
                disabled={totpBusy}
                className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                Verify &amp; Activate 2FA
              </button>
            </form>
          )}

          {user.totpEnabled && (
            <form onSubmit={disableTotp} className="space-y-2.5">
              <p className="text-xs text-emerald-700 font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> 2FA is protecting your account.
              </p>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit code to disable"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpPin}
                onChange={(e) => setTotpPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Current UPI PIN"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={totpBusy}
                className="w-full py-2 rounded-xl border border-red-200 text-red-600 text-xs font-bold hover:bg-red-50"
              >
                Disable 2FA
              </button>
            </form>
          )}
        </section>

        {/* Change UPI PIN */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#5f259f]" />
            Rotate UPI PIN
          </h3>
          <form onSubmit={handleChangePin} className="space-y-2.5">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Current UPI PIN"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
            />
            <input
              type="password"
              inputMode="numeric"
              minLength={4}
              maxLength={6}
              required
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="New 4 or 6 digit PIN"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={pinBusy}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
            >
              {pinBusy ? 'Updating...' : 'Update UPI PIN'}
            </button>
          </form>
        </section>

        {/* Spending Limits */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#5f259f]" />
            UPI Spending Limits
          </h3>
          <form onSubmit={handleUpdateLimits} className="space-y-2.5">
            <div>
              <label className="text-[11px] font-bold text-slate-500">Per-Transaction Max (₹)</label>
              <input
                type="number"
                min="100"
                required
                value={perTxLimit}
                onChange={(e) => setPerTxLimit(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-500">Daily Limit (₹)</label>
              <input
                type="number"
                min="100"
                required
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold"
              />
            </div>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              value={limitPin}
              onChange={(e) => setLimitPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Confirm UPI PIN"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={limitBusy}
              className="w-full py-2.5 rounded-xl bg-[#5f259f] text-white text-xs font-bold"
            >
              Save Limits
            </button>
          </form>
        </section>
      </div>

      {/* Active Devices & Sessions */}
      <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Laptop className="w-4 h-4 text-[#5f259f]" />
          Active Logged-In Devices ({sessions.length})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-center justify-between"
            >
              <div>
                <p className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  {s.deviceLabel}
                  {s.isCurrent && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-100 text-[#5f259f] text-[10px] font-bold">
                      This Device
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  IP: {s.ipAddress} • Active {formatTime(s.lastSeenAt)}
                </p>
              </div>
              {!s.isCurrent && (
                <button
                  onClick={() => revokeSession(s.id)}
                  className="px-3 py-1.5 rounded-xl border border-red-200 text-red-600 text-xs font-bold hover:bg-red-50"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Tamper-Proof Security Audit (Human-Friendly + Optional Technical Proofs) */}
      <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-2xl bg-emerald-100 text-emerald-700 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Tamper-Proof Payment Protection
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {auditReport?.valid
                  ? `All ${auditReport.totalTransactions} verified transactions across ${auditReport.totalBlocks} ledger blocks passed cryptographic integrity checks.`
                  : 'Every transaction is digitally signed and hash-chained against tampering.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={auditing}
              onClick={runIntegrityAudit}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${auditing ? 'animate-spin' : ''}`} />
              {auditing ? 'Checking...' : 'Run Security Audit'}
            </button>
            <button
              type="button"
              onClick={() => setShowTechProof((v) => !v)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1"
            >
              {showTechProof ? 'Hide' : 'Technical Proof'}
              {showTechProof ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {showTechProof && (
          <div className="pt-3 border-t border-slate-100">
            <BlockchainExplorer />
          </div>
        )}
      </section>
    </div>
  );
}
