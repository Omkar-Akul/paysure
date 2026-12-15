import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Store,
  User,
} from 'lucide-react';
import { apiFetch, setStoredToken } from '../lib/api';

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'google_onboard' | '2fa'
  const [role, setRole] = useState('user');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [upiHandle, setUpiHandle] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessCategory, setBusinessCategory] = useState('Food & Beverages');
  const [pin, setPin] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [pendingGoogleToken, setPendingGoogleToken] = useState('');
  const [googleProfile, setGoogleProfile] = useState(null);
  const [pending2faKind, setPending2faKind] = useState('password'); // 'password' | 'google'

  const [googleConfig, setGoogleConfig] = useState({ enabled: false, clientId: null });
  const [showGoogleGuide, setShowGoogleGuide] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const googleBtnRef = useRef(null);

  useEffect(() => {
    apiFetch('/api/auth/google/config')
      .then((cfg) => setGoogleConfig(cfg))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!googleConfig.enabled || !googleConfig.clientId) return;
    if (mode !== 'login' && mode !== 'register') return;

    function initGsi() {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleConfig.clientId,
        callback: handleGoogleCredential,
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 340,
        text: 'continue_with',
        shape: 'pill',
      });
    }

    if (window.google?.accounts?.id) {
      initGsi();
      return;
    }

    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', initGsi);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGsi;
    document.head.appendChild(script);
  }, [googleConfig, mode]);

  async function handleGoogleCredential(response) {
    setError('');
    setLoading(true);
    try {
      const idToken = response.credential;
      const res = await apiFetch('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      if (res.needsOnboarding) {
        setPendingGoogleToken(idToken);
        setGoogleProfile(res.googleProfile);
        setName(res.googleProfile.name || '');
        setUpiHandle(
          (res.googleProfile.email || '')
            .split('@')[0]
            .toLowerCase()
            .replace(/[^a-z0-9._-]/g, '')
        );
        setMode('google_onboard');
        return;
      }
      if (res.requires2fa) {
        setPendingGoogleToken(idToken);
        setPending2faKind('google');
        setTotpCode('');
        setMode('2fa');
        return;
      }
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      if (res.requires2fa) {
        setPending2faKind('password');
        setTotpCode('');
        setMode('2fa');
        return;
      }
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify2fa(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        pending2faKind === 'google'
          ? await apiFetch('/api/auth/google', {
              method: 'POST',
              body: JSON.stringify({ idToken: pendingGoogleToken, totpCode }),
            })
          : await apiFetch('/api/auth/login', {
              method: 'POST',
              body: JSON.stringify({ identifier, password, totpCode }),
            });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          phone,
          upiHandle,
          role,
          businessName: role === 'merchant' ? businessName : null,
          businessCategory: role === 'merchant' ? businessCategory : null,
          password,
          pin,
        }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleOnboard(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/google/complete', {
        method: 'POST',
        body: JSON.stringify({
          idToken: pendingGoogleToken,
          name,
          phone,
          upiHandle,
          role,
          businessName: role === 'merchant' ? businessName : null,
          businessCategory: role === 'merchant' ? businessCategory : null,
          pin,
        }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#2d0c57] via-[#5f259f] to-indigo-900 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Architecture & Security Guarantees */}
        <div className="lg:col-span-5 text-white space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-emerald-300">
            <ShieldCheck className="w-4 h-4" />
            Zero-Mock Cryptographic UPI Ledger
          </div>

          <div>
            <h1 className="text-4xl sm:text-5xl font-black tracking-tight">
              Pay<span className="text-emerald-300">Sure</span>
            </h1>
            <p className="text-purple-100 text-sm sm:text-base mt-3 leading-relaxed">
              Real blockchain-backed UPI payments with mutual trusted-circle bill forwarding, Gmail OAuth &amp; TOTP 2FA protection.
            </p>
          </div>

          <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-3xl p-5 space-y-3 text-xs text-purple-100">
            <p className="font-extrabold text-white uppercase tracking-wider text-[11px]">
              Security Guarantees
            </p>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
              <span>Salted <code>scrypt</code> password &amp; UPI PIN hashing with automatic brute-force lockout</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
              <span>Dedicated <code>Ed25519</code> keypair per user &amp; merchant encrypted at rest via <code>AES-256-GCM</code></span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
              <span>SHA-256 Merkle-tree blocks, HMAC-signed QRs &amp; optional Google Authenticator 2FA</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
              <span>Real bank-account linking (IFSC + hashed account ID) for deposits &amp; settlements</span>
            </div>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-7 bg-white rounded-3xl shadow-2xl p-6 sm:p-8">
          {(mode === 'login' || mode === 'register') && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-2xl mb-6">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
                className={`py-2.5 rounded-xl text-sm font-bold transition ${
                  mode === 'login' ? 'bg-white text-[#5f259f] shadow-sm' : 'text-slate-600'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('register');
                }}
                className={`py-2.5 rounded-xl text-sm font-bold transition ${
                  mode === 'register' ? 'bg-white text-[#5f259f] shadow-sm' : 'text-slate-600'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              {error}
            </div>
          )}

          {/* Google Sign-In Section */}
          {(mode === 'login' || mode === 'register') && (
            <div className="mb-5">
              {googleConfig.enabled ? (
                <div className="flex flex-col items-center gap-2">
                  <div ref={googleBtnRef} className="flex justify-center" />
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowGoogleGuide((v) => !v)}
                    className="w-full py-2.5 px-4 rounded-2xl border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-2.5 text-xs font-bold text-slate-700 transition"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                      <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.21 7.25 24 12 24Z" />
                      <path fill="#FBBC05" d="M5.02 14.03c-.25-.74-.39-1.53-.39-2.35s.14-1.61.39-2.35V6.19H1.01C.37 7.47 0 8.9 0 10.68s.37 3.21 1.01 4.49l4.01-1.14Z" />
                      <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.25 0 3.05 2.79 1.01 6.87l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z" />
                    </svg>
                    Continue with Google (Gmail OAuth)
                  </button>
                  {showGoogleGuide && (
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                      <p className="font-bold text-slate-800">Enable Live Google / Gmail Sign-In:</p>
                      <p>
                        Add your Google OAuth Web Client ID as <code>GOOGLE_CLIENT_ID=...</code> in{' '}
                        <code>.env</code> (authorized origin: <code>{window.location.origin}</code>) and restart the server. PaySure verifies tokens cryptographically via Google JWKS (<code>RS256</code>).
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase font-bold">
                  <span className="bg-white px-3 text-slate-400">or with Gmail / UPI ID</span>
                </div>
              </div>
            </div>
          )}

          {/* LOGIN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  Email (Gmail), Mobile Number, or UPI ID
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@gmail.com or handle@paysure"
                    className="w-full rounded-2xl border border-slate-200 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-2xl border border-slate-200 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-[#5f259f] hover:bg-purple-800 text-white font-bold text-sm shadow-lg shadow-purple-500/25 transition disabled:opacity-50"
              >
                {loading ? 'Verifying Credentials...' : 'Sign In Securely'}
              </button>
            </form>
          )}

          {/* 2FA TOTP CHALLENGE */}
          {mode === '2fa' && (
            <form onSubmit={handleVerify2fa} className="space-y-4">
              <div className="text-center space-y-1">
                <div className="w-12 h-12 rounded-2xl bg-purple-100 text-[#5f259f] mx-auto flex items-center justify-center">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h2 className="font-extrabold text-lg text-slate-900">Two-Factor Verification</h2>
                <p className="text-xs text-slate-500">
                  Enter the 6-digit code from your Authenticator app.
                </p>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full text-center tracking-[0.5em] text-2xl font-extrabold py-3.5 rounded-2xl border-2 border-slate-200 focus:border-[#5f259f] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="py-3 rounded-2xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || totpCode.length !== 6}
                  className="py-3 rounded-2xl bg-[#5f259f] text-white text-xs font-bold disabled:opacity-50"
                >
                  {loading ? 'Checking...' : 'Verify & Sign In'}
                </button>
              </div>
            </form>
          )}

          {/* REGISTER FORM */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRole('user')}
                  className={`p-3 rounded-2xl border-2 text-left transition flex items-center gap-2 ${
                    role === 'user'
                      ? 'border-[#5f259f] bg-purple-50 text-[#5f259f]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <User className="w-4 h-4 shrink-0" />
                  <div>
                    <p className="text-xs font-extrabold">Personal User</p>
                    <p className="text-[10px] opacity-75">Scan, Pay &amp; Share</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('merchant')}
                  className={`p-3 rounded-2xl border-2 text-left transition flex items-center gap-2 ${
                    role === 'merchant'
                      ? 'border-[#5f259f] bg-purple-50 text-[#5f259f]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Store className="w-4 h-4 shrink-0" />
                  <div>
                    <p className="text-xs font-extrabold">Merchant Shop</p>
                    <p className="text-[10px] opacity-75">Accept Signed QRs</p>
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your legal name"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Email (Gmail)</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">10-Digit Mobile</label>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="98XXXXXXXX"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">UPI ID Handle</label>
                  <div className="flex items-center rounded-xl border border-slate-200 overflow-hidden focus-within:ring-2 focus-within:ring-[#5f259f]">
                    <input
                      type="text"
                      required
                      value={upiHandle}
                      onChange={(e) => setUpiHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                      placeholder="yourhandle"
                      className="flex-1 min-w-0 px-3 py-2.5 text-sm focus:outline-none"
                    />
                    <span className="px-2.5 py-2.5 bg-slate-100 text-xs font-bold text-slate-600 border-l border-slate-200 shrink-0">
                      @paysure
                    </span>
                  </div>
                </div>
              </div>

              {role === 'merchant' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Shop / Business Name</label>
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Business name"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Category</label>
                    <select
                      value={businessCategory}
                      onChange={(e) => setBusinessCategory(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                    >
                      <option>Food & Beverages</option>
                      <option>Groceries & Retail</option>
                      <option>Pharmacy & Health</option>
                      <option>Electronics & Services</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Strong Password (8+ chars, letters &amp; digits)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    4 or 6 Digit UPI PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    minLength={4}
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-[#5f259f] hover:bg-purple-800 text-white font-bold text-sm shadow-lg shadow-purple-500/25 flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                {loading ? 'Generating Ed25519 Keys...' : 'Register PaySure Account'}
              </button>
            </form>
          )}

          {/* GOOGLE ONBOARDING FORM */}
          {mode === 'google_onboard' && googleProfile && (
            <form onSubmit={handleGoogleOnboard} className="space-y-4">
              <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-purple-50 border border-purple-100">
                {googleProfile.picture && (
                  <img
                    src={googleProfile.picture}
                    alt={googleProfile.name}
                    className="w-10 h-10 rounded-full"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#5f259f]">Verified Gmail Account</p>
                  <p className="text-sm font-extrabold text-slate-900 truncate">{googleProfile.email}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRole('user')}
                  className={`p-3 rounded-2xl border-2 text-left transition flex items-center gap-2 ${
                    role === 'user' ? 'border-[#5f259f] bg-purple-50 text-[#5f259f]' : 'border-slate-200'
                  }`}
                >
                  <User className="w-4 h-4" />
                  <span className="text-xs font-extrabold">Personal User</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('merchant')}
                  className={`p-3 rounded-2xl border-2 text-left transition flex items-center gap-2 ${
                    role === 'merchant' ? 'border-[#5f259f] bg-purple-50 text-[#5f259f]' : 'border-slate-200'
                  }`}
                >
                  <Store className="w-4 h-4" />
                  <span className="text-xs font-extrabold">Merchant</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">10-Digit Mobile</label>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="98XXXXXXXX"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">4 or 6 Digit UPI PIN</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    minLength={4}
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Choose UPI Handle</label>
                <div className="flex items-center rounded-xl border border-slate-200 overflow-hidden">
                  <input
                    type="text"
                    required
                    value={upiHandle}
                    onChange={(e) => setUpiHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                    className="flex-1 px-3.5 py-2.5 text-sm focus:outline-none"
                  />
                  <span className="px-3 py-2.5 bg-slate-100 text-xs font-bold text-slate-600 border-l">
                    @paysure
                  </span>
                </div>
              </div>

              {role === 'merchant' && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Business Name</label>
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-[#5f259f] text-white font-bold text-sm"
              >
                {loading ? 'Finalizing Account...' : 'Complete PaySure Setup'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
