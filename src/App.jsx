import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  AtSign,
  Bell,
  BellRing,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Forward,
  Home,
  Landmark,
  Lock,
  LogOut,
  Plus,
  QrCode,
  ShieldCheck,
  Store,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  formatINR,
  formatTime,
  getStoredToken,
  notifyBrowser,
  playChime,
  setStoredToken,
} from './lib/api';
import AuthScreen from './components/AuthScreen';
import QrScannerModal from './components/QrScannerModal';
import ScanPayFlow from './components/ScanPayFlow';
import IncomingRequestPopup from './components/IncomingRequestPopup';
import TrustedCircleView from './components/TrustedCircleView';
import MerchantPortal from './components/MerchantPortal';
import SecurityProfileView from './components/SecurityProfileView';
import MyQrModal from './components/MyQrModal';

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState('home'); // 'home' | 'circle' | 'activity' | 'chain' | 'security'

  const [connections, setConnections] = useState({
    accepted: [],
    incoming: [],
    outgoing: [],
  });
  const [requests, setRequests] = useState({ incoming: [], outgoing: [] });
  const [transactions, setTransactions] = useState([]);

  // Balance reveal via UPI PIN (authentic UPI app behavior)
  const [balanceVisible, setBalanceVisible] = useState(false);
  const [balancePinModal, setBalancePinModal] = useState(false);
  const [balancePin, setBalancePin] = useState('');
  const [balancePinErr, setBalancePinErr] = useState('');

  // Modals & Popups
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerInitialMode, setScannerInitialMode] = useState('camera');
  const [myQrOpen, setMyQrOpen] = useState(false);
  const [verifiedQr, setVerifiedQr] = useState(null);
  const [activeOutgoingReq, setActiveOutgoingReq] = useState(null);
  const [popupRequest, setPopupRequest] = useState(null);

  // Bank Deposit / Withdraw Modal
  const [bankTxModal, setBankTxModal] = useState(null); // 'deposit' | 'withdraw' | null
  const [bankTxAmount, setBankTxAmount] = useState('1000');
  const [bankTxBankId, setBankTxBankId] = useState('');
  const [bankTxPin, setBankTxPin] = useState('');
  const [bankTxError, setBankTxError] = useState('');
  const [bankTxBusy, setBankTxBusy] = useState(false);
  const [depositMethod, setDepositMethod] = useState('bank'); // 'stripe' | 'paypal' | 'bank'
  const [pendingReturnVerify, setPendingReturnVerify] = useState(null); // { kind: 'stripe' | 'paypal', id: string }
  const [returnPin, setReturnPin] = useState('');
  const [returnErr, setReturnErr] = useState('');
  const [returnBusy, setReturnBusy] = useState(false);
  const [gatewayConfig, setGatewayConfig] = useState({
    stripeEnabled: false,
    stripeTestMode: true,
    paypalEnabled: false,
    paypalMode: 'sandbox',
  });

  // Live alerts & PWA
  const [liveToast, setLiveToast] = useState(null);
  const [merchantAlert, setMerchantAlert] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [notifPerm, setNotifPerm] = useState(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'denied'
  );
  const [installPrompt, setInstallPrompt] = useState(null);

  const wsRef = useRef(null);

  const refreshData = useCallback(async () => {
    try {
      const [meRes, connRes, reqRes, txRes, gwRes] = await Promise.all([
        apiFetch('/api/auth/me'),
        apiFetch('/api/connections'),
        apiFetch('/api/payments/requests'),
        apiFetch('/api/transactions'),
        apiFetch('/api/payments/gateway/config').catch(() => ({
          stripeEnabled: false,
          paypalEnabled: false,
        })),
      ]);
      setUser(meRes.user);
      setConnections(connRes);
      setRequests(reqRes);
      setTransactions(txRes.transactions || []);
      setGatewayConfig(gwRes);

      const firstPending = (reqRes.incoming || []).find((r) => r.status === 'PENDING');
      if (firstPending) {
        setPopupRequest((prev) => prev || firstPending);
      }
    } catch {
      // handled by auth check
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    apiFetch('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        return refreshData();
      })
      .catch(() => setStoredToken(''))
      .finally(() => setBooting(false));
  }, [refreshData]);

  useEffect(() => {
    function onBeforeInstall(e) {
      e.preventDefault();
      setInstallPrompt(e);
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    if (!user) return;
    const token = getStoredToken();
    if (!token) return;

    let closedByUs = false;
    let reconnectTimer = null;

    function connect() {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => setWsConnected(true);

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.event === 'PAYMENT_REQUEST_INCOMING') {
            const incomingReq = msg.payload;
            playChime('alert');
            notifyBrowser(
              `PaySure Request: ${formatINR(incomingReq.amountPaise)}`,
              `${incomingReq.requester?.name} asks you to pay ${incomingReq.merchant?.name}`
            );
            setPopupRequest(incomingReq);
            refreshData();
          } else if (msg.event === 'PAYMENT_REQUEST_RESOLVED') {
            const resolved = msg.payload;
            if (resolved.status === 'APPROVED') {
              playChime('success');
              notifyBrowser(
                'PaySure: Payment Done ✓',
                `${resolved.payer?.name} paid ${formatINR(resolved.amountPaise)} at ${resolved.merchant?.name}`
              );
              setLiveToast({
                kind: 'success',
                title: `Payment Done by ${resolved.payer?.name}!`,
                body: `${formatINR(resolved.amountPaise)} paid at ${resolved.merchant?.name}${
                  resolved.payerMessage ? ` — “${resolved.payerMessage}”` : ''
                }`,
              });
            } else if (resolved.status === 'REJECTED') {
              playChime('reject');
              notifyBrowser(
                'PaySure: Request Rejected ✕',
                `${resolved.payer?.name} declined: ${resolved.rejectionReason}`
              );
              setLiveToast({
                kind: 'reject',
                title: `Rejected by ${resolved.payer?.name}`,
                body: `Reason: “${resolved.rejectionReason}”`,
              });
            }
            setActiveOutgoingReq((prev) =>
              prev && prev.id === resolved.id ? resolved : prev
            );
            setPopupRequest((prev) =>
              prev && prev.id === resolved.id ? null : prev
            );
            refreshData();
          } else if (
            msg.event === 'CONNECTION_REQUEST' ||
            msg.event === 'CONNECTION_UPDATED'
          ) {
            playChime('alert');
            refreshData();
          } else if (msg.event === 'PAYMENT_RECEIVED') {
            playChime('success');
            setMerchantAlert(msg.payload);
            setTimeout(() => setMerchantAlert(null), 9000);
            refreshData();
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUs) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    connect();
    return () => {
      closedByUs = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [user?.id, refreshData]);

  async function enableNotifications() {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  }

  async function handleCheckBalancePin(e) {
    e.preventDefault();
    setBalancePinErr('');
    try {
      const res = await apiFetch('/api/security/check-balance', {
        method: 'POST',
        body: JSON.stringify({ pin: balancePin }),
      });
      setUser((prev) => ({ ...prev, balancePaise: res.balancePaise }));
      setBalanceVisible(true);
      setBalancePinModal(false);
      setBalancePin('');
    } catch (err) {
      setBalancePinErr(err.message);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stripeSid = params.get('stripe_session_id');
    const ppOrder = params.get('paypal_order');
    const ppToken = params.get('token');
    const cancelled = params.get('gateway_cancelled');

    if (stripeSid) {
      setPendingReturnVerify({ kind: 'stripe', id: stripeSid });
      window.history.replaceState({}, '', '/');
    } else if (ppOrder && ppToken) {
      setPendingReturnVerify({ kind: 'paypal', id: ppToken });
      window.history.replaceState({}, '', '/');
    } else if (cancelled) {
      window.history.replaceState({}, '', '/');
      setLiveToast({
        kind: 'reject',
        title: 'Checkout Cancelled',
        body: 'No funds were added to your wallet.',
      });
    }
  }, []);

  async function handleGatewayReturnVerify(e) {
    e.preventDefault();
    if (!pendingReturnVerify) return;
    setReturnErr('');
    setReturnBusy(true);
    try {
      const endpoint =
        pendingReturnVerify.kind === 'stripe'
          ? '/api/payments/stripe/verify'
          : '/api/payments/paypal/capture';
      const body =
        pendingReturnVerify.kind === 'stripe'
          ? { sessionId: pendingReturnVerify.id, pin: returnPin }
          : { orderId: pendingReturnVerify.id, pin: returnPin };

      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setUser(res.user);
      setPendingReturnVerify(null);
      setReturnPin('');
      playChime('success');
      setLiveToast({
        kind: 'success',
        title: `${pendingReturnVerify.kind === 'stripe' ? 'Stripe' : 'PayPal'} Deposit Verified!`,
        body: `Added ${formatINR(res.transaction.amountPaise)} to your PaySure Wallet`,
      });
      refreshData();
    } catch (err) {
      setReturnErr(err.message);
    } finally {
      setReturnBusy(false);
    }
  }

  async function handleBankTransaction(e) {
    e.preventDefault();
    setBankTxError('');
    setBankTxBusy(true);
    try {
      if (bankTxModal === 'deposit' && depositMethod === 'stripe') {
        const res = await apiFetch('/api/payments/stripe/session', {
          method: 'POST',
          body: JSON.stringify({ amountRupees: Number(bankTxAmount) }),
        });
        window.location.href = res.url;
        return;
      }

      if (bankTxModal === 'deposit' && depositMethod === 'paypal') {
        const res = await apiFetch('/api/payments/paypal/order', {
          method: 'POST',
          body: JSON.stringify({ amountRupees: Number(bankTxAmount) }),
        });
        window.location.href = res.approveUrl;
        return;
      }

      const endpoint =
        bankTxModal === 'withdraw' ? '/api/wallet/withdraw' : '/api/wallet/deposit';
      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          bankId: bankTxBankId || user.bankAccounts?.[0]?.id,
          amountRupees: Number(bankTxAmount),
          pin: bankTxPin,
        }),
      });
      setUser(res.user);
      setBankTxModal(null);
      setBankTxPin('');
      playChime('success');
      setLiveToast({
        kind: 'success',
        title: bankTxModal === 'withdraw' ? 'Bank Settlement Initiated' : 'Bank Deposit Settled',
        body: `${formatINR(res.transaction.amountPaise)} • Verified`,
      });
      refreshData();
    } catch (err) {
      setBankTxError(err.message);
    } finally {
      setBankTxBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken('');
    setUser(null);
    setBalanceVisible(false);
    setPopupRequest(null);
    setActiveOutgoingReq(null);
    setVerifiedQr(null);
  }

  if (booting) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#5f259f] text-white gap-3">
        <ShieldCheck className="w-12 h-12 animate-pulse text-emerald-300" />
        <p className="font-bold text-sm tracking-wide">Loading PaySure Blockchain Wallet...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(u) => {
          setUser(u);
          setTab('home');
          setBalanceVisible(false);
          refreshData();
        }}
      />
    );
  }

  const pendingIncomingCount = (requests.incoming || []).filter(
    (r) => r.status === 'PENDING'
  ).length;
  const pendingConnCount = (connections.incoming || []).length;
  const isMerchant = user.role === 'merchant';

  const navItems = isMerchant
    ? [
        { id: 'home', label: 'Merchant', icon: Store },
        { id: 'activity', label: 'Activity', icon: Activity },
        { id: 'security', label: 'Security', icon: Landmark },
      ]
    : [
        { id: 'home', label: 'Home', icon: Home },
        { id: 'circle', label: 'Trusted', icon: Users, badge: pendingConnCount },
        { id: 'activity', label: 'Activity', icon: Activity, badge: pendingIncomingCount },
        { id: 'security', label: 'Security', icon: Landmark },
      ];

  function openBankModal(kind) {
    const hasGateway = gatewayConfig.stripeEnabled || gatewayConfig.paypalEnabled;
    const needsLinkedBank = kind === 'withdraw' || !hasGateway;
    if (needsLinkedBank && (!user.bankAccounts || user.bankAccounts.length === 0)) {
      setTab('security');
      setLiveToast({
        kind: 'reject',
        title: 'Link a Bank Account First',
        body: 'Select your bank & location in Security & Banks to auto-fill your real RBI IFSC.',
      });
      return;
    }
    if (kind === 'deposit') {
      if (gatewayConfig.stripeEnabled) setDepositMethod('stripe');
      else if (gatewayConfig.paypalEnabled) setDepositMethod('paypal');
      else setDepositMethod('bank');
    } else {
      setDepositMethod('bank');
    }
    setBankTxBankId(user.bankAccounts?.[0]?.id || '');
    setBankTxError('');
    setBankTxPin('');
    setBankTxModal(kind);
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-68 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="p-6 bg-gradient-to-br from-[#5f259f] to-indigo-800 text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h1 className="font-black text-xl tracking-tight">
                Pay<span className="text-emerald-300">Sure</span>
              </h1>
              <p className="text-[10px] text-purple-200 uppercase font-bold tracking-wider">
                {isMerchant ? 'Merchant Edition' : 'Blockchain UPI'}
              </p>
            </div>
          </div>
          <div className="mt-5 p-3 rounded-2xl bg-white/10 border border-white/15">
            <p className="text-xs font-bold truncate">{user.businessName || user.name}</p>
            <p className="text-[11px] text-purple-200 truncate">{user.upiId}</p>
            <div className="flex items-center justify-between mt-2">
              <p className="text-lg font-extrabold text-white">
                {balanceVisible ? formatINR(user.balancePaise) : '₹ •••••'}
              </p>
              <button
                onClick={() =>
                  balanceVisible ? setBalanceVisible(false) : setBalancePinModal(true)
                }
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25"
                title={balanceVisible ? 'Hide balance' : 'Check balance with UPI PIN'}
              >
                {balanceVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-bold transition ${
                  active
                    ? 'bg-purple-50 text-[#5f259f]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-5 h-5" />
                  {item.label}
                </span>
                {item.badge > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          {!isMerchant && (
            <div className="space-y-2 mt-4">
              <button
                onClick={() => {
                  setScannerInitialMode('camera');
                  setScannerOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-gradient-to-r from-[#5f259f] to-indigo-700 text-white font-bold text-sm shadow-lg shadow-purple-500/25 hover:opacity-95 transition"
              >
                <QrCode className="w-5 h-5" /> Scan &amp; Pay QR
              </button>
              <button
                onClick={() => setMyQrOpen(true)}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-2xl border border-purple-200 bg-purple-50/70 text-[#5f259f] font-bold text-xs hover:bg-purple-100 transition"
              >
                <QrCode className="w-4 h-4" /> Show My Receive QR
              </button>
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between px-2 text-xs">
            <span className="flex items-center gap-1.5 text-slate-500 font-medium">
              <span
                className={`w-2 h-2 rounded-full ${
                  wsConnected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
                }`}
              />
              {wsConnected ? 'Live Node Connected' : 'Reconnecting...'}
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-red-50 hover:text-red-600 transition"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-68 flex flex-col min-h-screen pb-24 lg:pb-8">
        {/* Top Mobile/Tablet Header */}
        <header className="sticky top-0 z-20 bg-[#5f259f] lg:bg-white lg:border-b lg:border-slate-200 text-white lg:text-slate-900 px-4 sm:px-6 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="w-9 h-9 rounded-full shrink-0 ring-2 ring-white/30 lg:ring-purple-200"
              />
            ) : (
              <div
                className="w-9 h-9 rounded-full text-white font-extrabold flex items-center justify-center text-xs shrink-0 ring-2 ring-white/30 lg:ring-purple-200"
                style={{ backgroundColor: user.avatarColor }}
              >
                {(user.businessName || user.name).slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="font-extrabold text-sm truncate">
                {user.businessName || user.name}
              </p>
              <p className="text-[11px] text-purple-200 lg:text-slate-500 truncate">
                {user.upiId} • {user.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                onClick={async () => {
                  installPrompt.prompt();
                  await installPrompt.userChoice;
                  setInstallPrompt(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Install
              </button>
            )}

            {notifPerm !== 'granted' && 'Notification' in window && (
              <button
                onClick={enableNotifications}
                title="Enable Push Notifications"
                className="px-3 py-1.5 rounded-xl bg-white/15 lg:bg-purple-50 text-white lg:text-[#5f259f] text-xs font-bold flex items-center gap-1"
              >
                <Bell className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Alerts</span>
              </button>
            )}

            {pendingIncomingCount > 0 && (
              <button
                onClick={() =>
                  setPopupRequest(
                    requests.incoming.find((r) => r.status === 'PENDING')
                  )
                }
                className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 animate-pulse"
              >
                <BellRing className="w-3.5 h-3.5" />
                {pendingIncomingCount} Request
              </button>
            )}

            <button
              onClick={handleLogout}
              className="lg:hidden p-2 rounded-xl bg-white/10 hover:bg-white/20"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Live Toast Banner */}
        {liveToast && (
          <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-4">
            <div
              className={`rounded-2xl p-4 shadow-md flex items-center justify-between gap-3 animate-pop ${
                liveToast.kind === 'success'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-red-600 text-white'
              }`}
            >
              <div className="flex items-center gap-3">
                {liveToast.kind === 'success' ? (
                  <CheckCircle2 className="w-6 h-6 shrink-0" />
                ) : (
                  <XCircle className="w-6 h-6 shrink-0" />
                )}
                <div>
                  <p className="font-extrabold text-sm">{liveToast.title}</p>
                  <p className="text-xs opacity-90">{liveToast.body}</p>
                </div>
              </div>
              <button
                onClick={() => setLiveToast(null)}
                className="p-1.5 rounded-full hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace Container */}
        <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 space-y-6">
          {tab === 'home' && isMerchant && (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-2 justify-end">
                <button
                  onClick={() => openBankModal('withdraw')}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                >
                  <Landmark className="w-4 h-4 text-[#5f259f]" /> Settle to Linked Bank
                </button>
              </div>
              <MerchantPortal
                user={user}
                transactions={transactions}
                liveIncomingAlert={merchantAlert}
              />
            </div>
          )}

          {tab === 'home' && !isMerchant && (
            <>
              {/* Hero Wallet Card */}
              <div className="bg-gradient-to-br from-[#5f259f] via-purple-700 to-indigo-800 text-white rounded-3xl p-5 sm:p-6 shadow-xl shadow-purple-900/15">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-purple-200 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-300" />
                      PaySure Blockchain Wallet
                    </p>
                    <div className="flex items-center gap-3 mt-1">
                      <p className="text-3xl sm:text-4xl font-black tracking-tight">
                        {balanceVisible ? formatINR(user.balancePaise) : '₹ •••••'}
                      </p>
                      <button
                        onClick={() =>
                          balanceVisible
                            ? setBalanceVisible(false)
                            : setBalancePinModal(true)
                        }
                        className="px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold flex items-center gap-1"
                      >
                        {balanceVisible ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" /> Hide
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" /> Check Balance
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      onClick={() => {
                        setScannerInitialMode('camera');
                        setScannerOpen(true);
                      }}
                      className="px-5 py-3 rounded-2xl bg-white text-[#5f259f] font-extrabold text-sm shadow-lg hover:bg-purple-50 flex items-center gap-2 transition"
                    >
                      <QrCode className="w-5 h-5" /> Scan Any QR
                    </button>
                    <button
                      onClick={() => openBankModal('deposit')}
                      className="px-4 py-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-bold text-sm flex items-center gap-1.5 transition"
                    >
                      <Plus className="w-4 h-4" /> Bank Deposit
                    </button>
                  </div>
                </div>

                {/* Quick 4-Tile Action Strip */}
                <div className="grid grid-cols-4 gap-2 sm:gap-4 mt-6 pt-5 border-t border-white/15 text-center">
                  <button
                    onClick={() => {
                      setScannerInitialMode('camera');
                      setScannerOpen(true);
                    }}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-white/10 transition"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
                      <QrCode className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-semibold">Scan QR</span>
                  </button>
                  <button
                    onClick={() => setMyQrOpen(true)}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-white/10 transition"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-emerald-400/25 text-emerald-200 flex items-center justify-center">
                      <QrCode className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-semibold">My QR</span>
                  </button>
                  <button
                    onClick={() => {
                      setScannerInitialMode('upi');
                      setScannerOpen(true);
                    }}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-white/10 transition"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
                      <AtSign className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-semibold">Pay UPI ID</span>
                  </button>
                  <button
                    onClick={() => setTab('circle')}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-white/10 transition relative"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
                      <Users className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-semibold">Trusted</span>
                    {pendingConnCount > 0 && (
                      <span className="absolute top-1 right-3 w-4 h-4 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black flex items-center justify-center">
                        {pendingConnCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Prompt to link bank if none yet */}
              {(user.bankAccounts || []).length === 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Landmark className="w-6 h-6 text-amber-700 shrink-0" />
                    <div>
                      <p className="font-extrabold text-sm text-amber-950">
                        Link Your Bank Account to Fund Your UPI Wallet
                      </p>
                      <p className="text-xs text-amber-800">
                        Add your bank IFSC &amp; account number in Security &amp; Banks to deposit funds with zero mock balances.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setTab('security')}
                    className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold shrink-0"
                  >
                    Link Bank Now
                  </button>
                </div>
              )}

              {/* Active Forwarded Request Tracker */}
              {(requests.outgoing || []).slice(0, 2).length > 0 && (
                <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Forwarded Payment Status
                    </h3>
                    <button
                      onClick={() => setTab('activity')}
                      className="text-xs font-bold text-[#5f259f]"
                    >
                      View All
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {requests.outgoing.slice(0, 2).map((req) => (
                      <div
                        key={req.id}
                        onClick={() => {
                          setActiveOutgoingReq(req);
                          setVerifiedQr(null);
                        }}
                        className={`p-4 rounded-2xl border-2 cursor-pointer transition ${
                          req.status === 'APPROVED'
                            ? 'border-emerald-200 bg-emerald-50/60'
                            : req.status === 'REJECTED'
                              ? 'border-red-200 bg-red-50/60'
                              : 'border-amber-200 bg-amber-50/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              {req.merchant?.name}
                            </p>
                            <p className="text-xl font-extrabold text-slate-900">
                              {formatINR(req.amountPaise)}
                            </p>
                            <p className="text-xs text-slate-600">
                              Sent to <strong>{req.payer?.name}</strong>
                            </p>
                          </div>
                          {req.status === 'APPROVED' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-xs font-bold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Paid
                            </span>
                          ) : req.status === 'REJECTED' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-600 text-white text-xs font-bold">
                              <XCircle className="w-3.5 h-3.5" /> Rejected
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-xs font-bold animate-pulse">
                              Waiting...
                            </span>
                          )}
                        </div>
                        {req.status === 'APPROVED' && req.payerMessage && (
                          <p className="text-xs font-medium text-emerald-900 mt-2 bg-white/80 rounded-xl px-2.5 py-1.5">
                            Message: “{req.payerMessage}”
                          </p>
                        )}
                        {req.status === 'REJECTED' && req.rejectionReason && (
                          <p className="text-xs font-medium text-red-900 mt-2 bg-white/80 rounded-xl px-2.5 py-1.5">
                            Reason: “{req.rejectionReason}”
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Trusted Circle & Recent Activity Split */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                <section className="md:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Trusted Circle ({connections.accepted.length})
                    </h3>
                    <button
                      onClick={() => setTab('circle')}
                      className="text-xs font-bold text-[#5f259f]"
                    >
                      Manage
                    </button>
                  </div>
                  {connections.accepted.length === 0 ? (
                    <div className="text-xs text-slate-500 py-4 space-y-2">
                      <p>No mutually accepted trusted contacts yet.</p>
                      <button
                        onClick={() => setTab('circle')}
                        className="px-3 py-1.5 rounded-xl bg-purple-100 text-[#5f259f] font-bold"
                      >
                        Invite Trusted User
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {connections.accepted.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between p-2.5 rounded-2xl bg-slate-50 border border-slate-100"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className="w-9 h-9 rounded-full text-white font-bold flex items-center justify-center text-xs shrink-0"
                              style={{ backgroundColor: c.peer.avatarColor }}
                            >
                              {c.peer.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-xs text-slate-900 truncate">
                                {c.peer.name}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {c.peer.upiId}
                              </p>
                            </div>
                          </div>
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                            Mutual
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="md:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Recent Blockchain Activity
                    </h3>
                    <button
                      onClick={() => setTab('activity')}
                      className="text-xs font-bold text-[#5f259f]"
                    >
                      All Transactions
                    </button>
                  </div>
                  {transactions.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      No transactions yet. Link a bank account to deposit funds and make your first UPI payment.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {transactions.slice(0, 5).map((tx) => {
                        const isCredit =
                          (tx.to?.id === user.id && tx.from?.id !== user.id) ||
                          tx.type === 'BANK_DEPOSIT';
                        const isInitiatorOnly =
                          tx.type === 'DELEGATED_PAY' &&
                          tx.initiatedBy?.id === user.id &&
                          tx.from?.id !== user.id;
                        return (
                          <div
                            key={tx.id}
                            className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-slate-100 hover:bg-slate-50"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                  isCredit
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : isInitiatorOnly
                                      ? 'bg-purple-100 text-[#5f259f]'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {isCredit ? (
                                  <ArrowDownLeft className="w-4 h-4" />
                                ) : isInitiatorOnly ? (
                                  <Forward className="w-4 h-4" />
                                ) : (
                                  <ArrowUpRight className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-xs text-slate-900 truncate">
                                  {tx.type === 'BANK_DEPOSIT'
                                    ? 'Bank Deposit'
                                    : tx.type === 'BANK_WITHDRAWAL'
                                      ? 'Bank Withdrawal'
                                      : isInitiatorOnly
                                        ? `${tx.to.name} (Paid by ${tx.from.name})`
                                        : tx.type === 'DELEGATED_PAY'
                                          ? `${tx.to.name} (For ${tx.initiatedBy.name})`
                                          : tx.to.id === user.id
                                            ? `From ${tx.from.name}`
                                            : tx.to.name}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                                  Verified • {formatTime(tx.createdAt)}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`font-extrabold text-sm shrink-0 ${
                                isCredit
                                  ? 'text-emerald-600'
                                  : isInitiatorOnly
                                    ? 'text-[#5f259f]'
                                    : 'text-slate-900'
                              }`}
                            >
                              {isCredit ? '+' : isInitiatorOnly ? '' : '-'}
                              {formatINR(tx.amountPaise)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {tab === 'circle' && !isMerchant && (
            <TrustedCircleView connections={connections} onRefresh={refreshData} />
          )}

          {tab === 'activity' && (
            <div className="space-y-6">
              {!isMerchant && (
                <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Delegated Payment Requests (Sent &amp; Received)
                  </h3>
                  {requests.incoming.length === 0 && requests.outgoing.length === 0 ? (
                    <p className="text-xs text-slate-500 py-3">
                      No forwarded payment requests yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {[...requests.incoming, ...requests.outgoing]
                        .sort((a, b) => b.createdAt - a.createdAt)
                        .map((req) => {
                          const iAmPayer = req.payer?.id === user.id;
                          return (
                            <div
                              key={req.id}
                              className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-extrabold text-slate-900">
                                    {iAmPayer
                                      ? `From ${req.requester?.name}`
                                      : `To ${req.payer?.name}`}{' '}
                                    → {req.merchant?.name}
                                  </span>
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                      req.status === 'APPROVED'
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : req.status === 'REJECTED'
                                          ? 'bg-red-100 text-red-700'
                                          : req.status === 'PENDING'
                                            ? 'bg-amber-100 text-amber-800'
                                            : 'bg-slate-200 text-slate-600'
                                    }`}
                                  >
                                    {req.status}
                                  </span>
                                </div>
                                {req.requesterNote && (
                                  <p className="text-xs text-slate-600">
                                    Request Note: “{req.requesterNote}”
                                  </p>
                                )}
                                {req.payerMessage && (
                                  <p className="text-xs text-emerald-700 font-medium">
                                    Payer Message: “{req.payerMessage}”
                                  </p>
                                )}
                                {req.rejectionReason && (
                                  <p className="text-xs text-red-700 font-medium">
                                    Rejection Reason: “{req.rejectionReason}”
                                  </p>
                                )}
                                <p className="text-[10px] text-slate-400">
                                  {formatTime(req.createdAt)}
                                  {req.status === 'APPROVED' && ' • Verified & Settled'}
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="text-base font-extrabold text-slate-900">
                                  {formatINR(req.amountPaise)}
                                </span>
                                {iAmPayer && req.status === 'PENDING' && (
                                  <button
                                    onClick={() => setPopupRequest(req)}
                                    className="px-3.5 py-2 rounded-xl bg-[#5f259f] text-white text-xs font-bold"
                                  >
                                    Respond
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </section>
              )}

              <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Full Immutable Transaction Ledger
                </h3>
                {transactions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">No ledger entries yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {transactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-100 text-[#5f259f]">
                              {tx.type}
                            </span>
                            <span className="text-xs font-bold text-slate-900">
                              {tx.from.upiId} → {tx.to.upiId}
                            </span>
                          </div>
                          {tx.note && <p className="text-xs text-slate-600">Note: “{tx.note}”</p>}
                          {tx.payerMessage && tx.type === 'DELEGATED_PAY' && (
                            <p className="text-xs text-emerald-700">Message: “{tx.payerMessage}”</p>
                          )}
                          <p className="text-[10px] text-emerald-700 font-medium flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3" /> Digitally Signed &amp; Verified
                          </p>
                        </div>
                        <div className="text-left sm:text-right shrink-0">
                          <p className="font-extrabold text-sm text-slate-900">
                            {formatINR(tx.amountPaise)}
                          </p>
                          <p className="text-[10px] text-slate-400">{formatTime(tx.createdAt)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'security' && (
            <SecurityProfileView user={user} onUserUpdated={(u) => setUser(u)} />
          )}
        </main>
      </div>

      {/* Mobile & Tablet Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 px-1 pt-1.5 pb-safe flex items-center justify-around shadow-[0_-4px_20px_rgba(15,23,42,0.06)]">
        {navItems.slice(0, 2).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold ${
                active ? 'text-[#5f259f]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span className="absolute top-0.5 right-1.5 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {!isMerchant && (
          <button
            onClick={() => {
              setScannerInitialMode('camera');
              setScannerOpen(true);
            }}
            className="-mt-6 w-14 h-14 rounded-2xl bg-gradient-to-br from-[#5f259f] to-indigo-700 text-white shadow-lg shadow-purple-500/35 flex items-center justify-center ring-4 ring-white"
            aria-label="Scan QR"
          >
            <QrCode className="w-6 h-6" />
          </button>
        )}

        {navItems.slice(2).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold ${
                active ? 'text-[#5f259f]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span className="absolute top-0.5 right-1.5 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Personal Receive QR Modal */}
      <MyQrModal
        open={myQrOpen}
        user={user}
        onClose={() => setMyQrOpen(false)}
      />

      {/* QR Scanner / UPI ID Modal */}
      <QrScannerModal
        open={scannerOpen}
        initialMode={scannerInitialMode}
        onClose={() => setScannerOpen(false)}
        onVerifiedMerchant={(qrData) => {
          setScannerOpen(false);
          setActiveOutgoingReq(null);
          setVerifiedQr(qrData);
        }}
      />

      {/* Scan & Pay / Forward Flow Modal */}
      {(verifiedQr || activeOutgoingReq) && (
        <ScanPayFlow
          verifiedQr={verifiedQr}
          user={user}
          acceptedConnections={connections.accepted}
          activeOutgoingRequest={activeOutgoingReq}
          onClose={() => {
            setVerifiedQr(null);
            setActiveOutgoingReq(null);
          }}
          onPaymentComplete={(updatedUser) => {
            setUser(updatedUser);
            playChime('success');
            refreshData();
          }}
          onForwardCreated={(createdReq) => {
            setActiveOutgoingReq(createdReq);
            refreshData();
          }}
          onClearOutgoing={() => {
            setActiveOutgoingReq(null);
            setVerifiedQr(null);
          }}
          onOpenTrustedCircle={() => setTab('circle')}
        />
      )}

      {/* Real-Time In-App Popup for Trusted User B */}
      {popupRequest && (
        <IncomingRequestPopup
          request={popupRequest}
          userBalancePaise={user.balancePaise}
          onClose={() => setPopupRequest(null)}
          onResolved={(res) => {
            setPopupRequest(null);
            if (res.user) setUser(res.user);
            playChime(res.request?.status === 'APPROVED' ? 'success' : 'reject');
            refreshData();
          }}
        />
      )}

      {/* Check Balance PIN Modal */}
      {balancePinModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#5f259f]" />
                <h3 className="font-extrabold text-base">Verify UPI PIN</h3>
              </div>
              <button
                onClick={() => setBalancePinModal(false)}
                className="p-1.5 rounded-full hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {balancePinErr && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {balancePinErr}
              </div>
            )}
            <form onSubmit={handleCheckBalancePin} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                required
                value={balancePin}
                onChange={(e) => setBalancePin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="w-full text-center tracking-[0.5em] rounded-2xl border border-slate-200 px-4 py-3 text-xl font-bold focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
              />
              <button
                type="submit"
                disabled={balancePin.length < 4}
                className="w-full py-3 rounded-2xl bg-[#5f259f] text-white font-bold text-sm disabled:opacity-50"
              >
                Reveal Wallet Balance
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Bank Deposit / Withdraw Modal */}
      {bankTxModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Landmark className="w-5 h-5 text-[#5f259f]" />
                <h3 className="font-extrabold text-base">
                  {bankTxModal === 'withdraw' ? 'Settle to Linked Bank' : 'Deposit from Linked Bank'}
                </h3>
              </div>
              <button
                onClick={() => setBankTxModal(null)}
                className="p-1.5 rounded-full hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {bankTxError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {bankTxError}
              </div>
            )}
            <form onSubmit={handleBankTransaction} className="space-y-3.5">
              {bankTxModal === 'deposit' && (gatewayConfig.stripeEnabled || gatewayConfig.paypalEnabled) && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5">
                    Select Payment Method
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {gatewayConfig.stripeEnabled && (
                      <button
                        type="button"
                        onClick={() => setDepositMethod('stripe')}
                        className={`p-2.5 rounded-xl border-2 text-xs font-bold text-left ${
                          depositMethod === 'stripe'
                            ? 'border-[#5f259f] bg-purple-50 text-[#5f259f]'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        Stripe {gatewayConfig.stripeTestMode ? 'Sandbox' : 'Live'}
                      </button>
                    )}
                    {gatewayConfig.paypalEnabled && (
                      <button
                        type="button"
                        onClick={() => setDepositMethod('paypal')}
                        className={`p-2.5 rounded-xl border-2 text-xs font-bold text-left ${
                          depositMethod === 'paypal'
                            ? 'border-[#5f259f] bg-purple-50 text-[#5f259f]'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        PayPal {gatewayConfig.paypalMode === 'sandbox' ? 'Sandbox' : 'Live'}
                      </button>
                    )}
                    {(user.bankAccounts || []).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDepositMethod('bank')}
                        className={`p-2.5 rounded-xl border-2 text-xs font-bold text-left ${
                          depositMethod === 'bank'
                            ? 'border-[#5f259f] bg-purple-50 text-[#5f259f]'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        Linked Bank
                      </button>
                    )}
                  </div>
                </div>
              )}

              {(bankTxModal === 'withdraw' || depositMethod === 'bank') && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Linked Bank Account
                  </label>
                  <select
                    value={bankTxBankId}
                    onChange={(e) => setBankTxBankId(e.target.value)}
                    className="w-full rounded-2xl border border-slate-200 px-3.5 py-2.5 text-xs font-bold"
                  >
                    {(user.bankAccounts || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} (••••{b.accountLast4}) — {b.ifsc}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Amount ({depositMethod === 'stripe' && bankTxModal === 'deposit' ? '₹50 to ₹1,00,000' : '₹10 to ₹1,00,000'})
                </label>
                <input
                  type="number"
                  min={depositMethod === 'stripe' && bankTxModal === 'deposit' ? '50' : '1'}
                  max="100000"
                  required
                  value={bankTxAmount}
                  onChange={(e) => setBankTxAmount(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 px-4 py-2.5 text-lg font-extrabold focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                />
                {bankTxModal === 'deposit' && depositMethod === 'paypal' && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    PayPal Sandbox charges approx. ${Math.max(0.5, Number(bankTxAmount || 0) / 85).toFixed(2)} USD (₹0 real money in Sandbox).
                  </p>
                )}
              </div>

              {(bankTxModal === 'withdraw' || depositMethod === 'bank') && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Enter UPI PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={bankTxPin}
                    onChange={(e) => setBankTxPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="w-full text-center tracking-[0.5em] rounded-2xl border border-slate-200 px-4 py-2.5 text-lg font-bold focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={
                  bankTxBusy ||
                  ((bankTxModal === 'withdraw' || depositMethod === 'bank') && bankTxPin.length < 4)
                }
                className="w-full py-3 rounded-2xl bg-[#5f259f] hover:bg-purple-800 text-white font-bold text-sm disabled:opacity-50"
              >
                {bankTxBusy
                  ? 'Processing...'
                  : bankTxModal === 'withdraw'
                    ? `Withdraw ${formatINR(Number(bankTxAmount || 0) * 100)}`
                    : depositMethod === 'stripe'
                      ? `Continue to Stripe (${formatINR(Number(bankTxAmount || 0) * 100)})`
                      : depositMethod === 'paypal'
                        ? `Continue to PayPal (${formatINR(Number(bankTxAmount || 0) * 100)})`
                        : `Deposit ${formatINR(Number(bankTxAmount || 0) * 100)}`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Confirm UPI PIN After Stripe / PayPal Sandbox Return */}
      {pendingReturnVerify && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 space-y-4 animate-pop">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <h3 className="font-extrabold text-base">
                  Finalize {pendingReturnVerify.kind === 'stripe' ? 'Stripe' : 'PayPal'} Deposit
                </h3>
              </div>
              <button
                onClick={() => setPendingReturnVerify(null)}
                className="p-1.5 rounded-full hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Payment approved! Enter your PaySure UPI PIN to verify and seal this deposit into your wallet.
            </p>
            {returnErr && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {returnErr}
              </div>
            )}
            <form onSubmit={handleGatewayReturnVerify} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                required
                value={returnPin}
                onChange={(e) => setReturnPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="w-full text-center tracking-[0.5em] rounded-2xl border border-slate-200 px-4 py-3 text-xl font-bold focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
              />
              <button
                type="submit"
                disabled={returnBusy || returnPin.length < 4}
                className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm disabled:opacity-50"
              >
                {returnBusy ? 'Verifying & Sealing Block...' : 'Verify & Credit Wallet'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
