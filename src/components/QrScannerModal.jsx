import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AtSign,
  Camera,
  ClipboardPaste,
  ImagePlus,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

export default function QrScannerModal({ open, initialMode = 'camera', onClose, onVerifiedMerchant }) {
  const [mode, setMode] = useState(initialMode); // 'camera' | 'upload' | 'paste' | 'upi'
  const [cameraError, setCameraError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [upiInput, setUpiInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError('');
    setCameraError('');
  }, [open, initialMode]);

  useEffect(() => {
    if (!open || mode !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    async function startCamera() {
      setCameraError('');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera API unavailable in this browser. Upload a QR image, paste a QR link, or enter a UPI ID.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraActive(true);
          scanLoop();
        }
      } catch {
        setCameraError('Camera access denied or no webcam found. Use Upload QR Image, Paste QR Link, or Pay by UPI ID.');
      }
    }

    function scanLoop() {
      if (cancelled || !videoRef.current || !canvasRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });
        if (code && code.data) {
          stopCamera();
          verifyAndProceed(code.data);
          return;
        }
      }
      rafRef.current = requestAnimationFrame(scanLoop);
    }

    startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, mode]);

  function stopCamera() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  async function verifyAndProceed(qrPayload) {
    setError('');
    setVerifying(true);
    try {
      const res = await apiFetch('/api/qr/verify', {
        method: 'POST',
        body: JSON.stringify({ qrPayload }),
      });
      stopCamera();
      onVerifiedMerchant({ ...res, rawQrPayload: qrPayload });
    } catch (err) {
      setError(err.message || 'Invalid or tampered QR code');
    } finally {
      setVerifying(false);
    }
  }

  async function resolveUpiOrPhone(e) {
    e.preventDefault();
    setError('');
    setVerifying(true);
    try {
      const res = await apiFetch(
        `/api/accounts/resolve?identifier=${encodeURIComponent(upiInput.trim())}`
      );
      stopCamera();
      onVerifiedMerchant({
        verified: true,
        kind: res.account.role,
        merchant: res.account,
        rawQrPayload: null,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setVerifying(false);
    }
  }

  function handleImageUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height);
        if (code && code.data) {
          verifyAndProceed(code.data);
        } else {
          setError('No readable QR code found in the uploaded image.');
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#5f259f] to-indigo-700 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/15">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base">Scan QR or Pay UPI ID</h2>
              <p className="text-xs text-purple-100 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                HMAC-SHA256 Signed QR Verification
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-2 rounded-full hover:bg-white/15 transition"
            aria-label="Close scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-4 gap-1 p-1.5 bg-slate-100 mx-4 mt-4 rounded-2xl text-[11px] font-semibold">
          <button
            onClick={() => setMode('camera')}
            className={`flex items-center justify-center gap-1 py-2 rounded-xl transition ${
              mode === 'camera' ? 'bg-white text-[#5f259f] shadow-sm' : 'text-slate-600'
            }`}
          >
            <Camera className="w-3.5 h-3.5" /> Camera
          </button>
          <button
            onClick={() => setMode('upload')}
            className={`flex items-center justify-center gap-1 py-2 rounded-xl transition ${
              mode === 'upload' ? 'bg-white text-[#5f259f] shadow-sm' : 'text-slate-600'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" /> Image
          </button>
          <button
            onClick={() => setMode('paste')}
            className={`flex items-center justify-center gap-1 py-2 rounded-xl transition ${
              mode === 'paste' ? 'bg-white text-[#5f259f] shadow-sm' : 'text-slate-600'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" /> QR Link
          </button>
          <button
            onClick={() => setMode('upi')}
            className={`flex items-center justify-center gap-1 py-2 rounded-xl transition ${
              mode === 'upi' ? 'bg-white text-[#5f259f] shadow-sm' : 'text-slate-600'
            }`}
          >
            <AtSign className="w-3.5 h-3.5" /> UPI ID
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'camera' && (
            <div className="relative aspect-square max-h-64 w-full rounded-2xl bg-slate-900 overflow-hidden flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
              />
              <canvas ref={canvasRef} className="hidden" />
              {cameraActive && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-44 h-44 border-2 border-emerald-400 rounded-2xl shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
                </div>
              )}
              {!cameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-5 text-slate-300 text-xs">
                  <Camera className="w-8 h-8 mb-2 text-purple-300" />
                  <p>{cameraError || 'Initializing camera scanner...'}</p>
                </div>
              )}
            </div>
          )}

          {mode === 'upload' && (
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-purple-300 bg-purple-50/50 hover:bg-purple-50 rounded-2xl p-8 cursor-pointer transition text-center">
              <ImagePlus className="w-9 h-9 text-[#5f259f] mb-2" />
              <p className="text-sm font-semibold text-slate-800">Upload Merchant or User QR PNG</p>
              <p className="text-xs text-slate-500 mt-1">
                Scan any QR downloaded from a registered PaySure Merchant Portal
              </p>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
            </label>
          )}

          {mode === 'paste' && (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-600">
                Paste Signed PaySure QR Payload
              </label>
              <textarea
                rows={3}
                value={pasteInput}
                onChange={(e) => setPasteInput(e.target.value)}
                placeholder="paysure://pay?v=1&k=merchant&pa=..."
                className="w-full rounded-2xl border border-slate-200 px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
              />
              <button
                disabled={!pasteInput.trim() || verifying}
                onClick={() => verifyAndProceed(pasteInput.trim())}
                className="w-full py-3 rounded-xl bg-[#5f259f] text-white text-sm font-bold hover:bg-purple-800 disabled:opacity-50 transition"
              >
                {verifying ? 'Verifying Signature...' : 'Verify QR & Proceed'}
              </button>
            </div>
          )}

          {mode === 'upi' && (
            <form onSubmit={resolveUpiOrPhone} className="space-y-3">
              <label className="block text-xs font-semibold text-slate-600">
                Enter Registered UPI ID or 10-Digit Mobile Number
              </label>
              <input
                type="text"
                required
                value={upiInput}
                onChange={(e) => setUpiInput(e.target.value)}
                placeholder="e.g. shopname@paysure or 98XXXXXXXX"
                className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#5f259f]"
              />
              <button
                type="submit"
                disabled={!upiInput.trim() || verifying}
                className="w-full py-3 rounded-xl bg-[#5f259f] text-white text-sm font-bold hover:bg-purple-800 disabled:opacity-50 transition"
              >
                {verifying ? 'Looking Up Account...' : 'Verify Recipient & Proceed'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
