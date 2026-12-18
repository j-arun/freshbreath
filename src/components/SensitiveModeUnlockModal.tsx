import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Check,
  KeyRound,
  Lock,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  beginTotpSetupOnServer,
  confirmTotpSetupOnServer,
  SensitiveUnlockError,
  unlockSensitiveModeOnServer,
} from '../utils/gatewayApi';

interface AuthenticatorEnrollmentPanelProps {
  token: string;
  totpEnabled: boolean;
  onEnrolled: () => void;
}

export const AuthenticatorEnrollmentPanel: React.FC<AuthenticatorEnrollmentPanelProps> = ({
  token,
  totpEnabled,
  onEnrolled,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [setupData, setSetupData] = useState<{
    qrDataUrl: string;
    manualSecret: string;
    serverUtc: string;
  } | null>(null);
  const [code, setCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleBeginSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase.trim()) {
      setError('Enter your vault passphrase first.');
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await beginTotpSetupOnServer(token, passphrase.trim());
      setSetupData({
        qrDataUrl: res.qrDataUrl,
        manualSecret: res.manualSecret,
        serverUtc: res.serverUtc,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Authenticator setup.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase.trim() || !code.trim()) {
      setError('Enter your passphrase and the 6-digit code from your Authenticator app.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await confirmTotpSetupOnServer(token, passphrase.trim(), code.trim());
      setSetupData(null);
      setPassphrase('');
      setCode('');
      setSuccessMsg('Authenticator app verified and bound to your encrypted vault.');
      onEnrolled();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid 6-digit Authenticator code.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopySecret = async () => {
    if (!setupData) return;
    try {
      await navigator.clipboard.writeText(setupData.manualSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {totpEnabled && !setupData && (
        <div className="rounded-xl border border-teal-200/80 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-950 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
          <span>
            Authenticator App (TOTP 2FA) is active. Unlocking Sensitive Mode or managing Copy 2 requires your Passphrase + 6-digit code.
          </span>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-teal-200/80 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-950">
          {successMsg}
        </div>
      )}

      {!setupData ? (
        <form onSubmit={handleBeginSetup} className="flex flex-col gap-2.5">
          <div>
            <label htmlFor="totp-setup-passphrase" className="block text-[11px] font-semibold text-slate-700 mb-1">
              {totpEnabled
                ? 'Re-bind or rotate Authenticator (requires vault passphrase)'
                : 'Enter vault passphrase to generate your Authenticator QR code'}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="totp-setup-passphrase"
                type="password"
                autoComplete="off"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="word-word-word-word-word-word"
                className="flex-1 rounded-xl glass-input px-3 py-2 text-xs font-mono"
              />
              <button
                type="submit"
                disabled={busy || !passphrase.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{busy ? 'Generating...' : totpEnabled ? 'Rotate Authenticator QR' : 'Setup Authenticator QR'}</span>
              </button>
            </div>
          </div>
          {error && (
            <div className="rounded-xl bg-red-50/75 border border-red-200/80 px-3 py-2 text-xs text-red-800">
              {error}
            </div>
          )}
        </form>
      ) : (
        <form onSubmit={handleConfirmSetup} className="rounded-xl glass-subpanel p-4 flex flex-col gap-3">
          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
            <span>Scan with Google Authenticator, Microsoft Authenticator, or Authy</span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            <img
              src={setupData.qrDataUrl}
              alt="Authenticator QR Code"
              className="w-40 h-40 rounded-xl border border-white bg-white p-1.5 shrink-0"
            />
            <div className="flex-1 flex flex-col gap-2 text-xs text-slate-700 w-full">
              <p className="leading-relaxed">
                1. Scan this QR code with Google Authenticator, Aegis, 2FAS, or Authy (generated offline locally). Verification expects current UTC time (<span className="font-mono text-[11px]">{setupData.serverUtc.replace(/\.\d{3}Z$/, 'Z')}</span>).
              </p>
              <div>
                <div className="text-[11px] font-semibold text-slate-600 mb-1">
                  Or enter setup key manually:
                </div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 rounded-lg bg-white/80 border border-slate-200 px-2.5 py-1.5 font-mono text-[11px] break-all">
                    {setupData.manualSecret}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopySecret}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0 inline-flex items-center gap-1"
                  >
                    {copiedSecret ? <Check className="w-3 h-3 text-teal-700" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-white/60 items-end">
            <div className="sm:col-span-7">
              <label htmlFor="totp-confirm-code" className="block text-[11px] font-semibold text-slate-700 mb-1">
                2. Enter 6-digit code shown in your Authenticator app
              </label>
              <input
                id="totp-confirm-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full rounded-xl glass-input px-3 py-2 text-sm font-mono tracking-widest"
              />
            </div>
            <div className="sm:col-span-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSetupData(null);
                  setCode('');
                  setError(null);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || code.length !== 6}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{busy ? 'Verifying...' : 'Verify & Bind'}</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50/75 border border-red-200/80 px-3 py-2 text-xs text-red-800">
              {error}
            </div>
          )}
        </form>
      )}
    </div>
  );
};

interface SensitiveModeUnlockModalProps {
  token: string;
  totpEnabled: boolean;
  onTotpEnrolled: () => void;
  onUnlocked: () => void;
  onClose: () => void;
}

export const SensitiveModeUnlockModal: React.FC<SensitiveModeUnlockModalProps> = ({
  token,
  totpEnabled,
  onTotpEnrolled,
  onUnlocked,
  onClose,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsSetup, setNeedsSetup] = useState(!totpEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlockSensitiveMode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase.trim() || totpCode.trim().length !== 6) {
      setError('Enter both your Vault Passphrase and your 6-digit Authenticator code.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await unlockSensitiveModeOnServer(token, passphrase.trim(), totpCode.trim());
      setPassphrase('');
      setTotpCode('');
      onUnlocked();
    } catch (err) {
      if (err instanceof SensitiveUnlockError && err.needsTotpSetup) {
        setNeedsSetup(true);
      }
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sensitive-unlock-title"
    >
      <div className="w-full max-w-lg glass-modal rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-6 py-4 bg-amber-50/80 border-b border-amber-200/80 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-amber-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="sensitive-unlock-title" className="text-base font-bold text-slate-900">
                Unlock Sensitive Mode · Two-Factor Guard
              </h2>
              <p className="text-xs text-amber-900">
                Sensitive Mode activates Copy 2 (your Inferred Knowledge Profile). Passphrase + Authenticator verification is required.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sensitive mode dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex flex-col gap-4">
          {needsSetup ? (
            <div className="flex flex-col gap-3">
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/65 px-3.5 py-3 text-xs text-amber-950 leading-relaxed">
                <span className="font-semibold">Authenticator Required: </span>
                To protect your behavioral patterns in Copy 2 from unauthorized access, bind your Authenticator app once below before entering Sensitive Mode.
              </div>
              <AuthenticatorEnrollmentPanel
                token={token}
                totpEnabled={totpEnabled}
                onEnrolled={() => {
                  onTotpEnrolled();
                  setNeedsSetup(false);
                }}
              />
            </div>
          ) : (
            <form onSubmit={handleUnlockSensitiveMode} className="flex flex-col gap-4">
              <div className="rounded-xl glass-subpanel p-3.5 text-xs text-slate-700 leading-relaxed">
                Normal Mode uses only <span className="font-semibold">Copy 1 (Original Explicit Profile)</span>. Unlocking{' '}
                <span className="font-semibold text-amber-900">Sensitive Mode</span> lets your Private Local LLM read{' '}
                <span className="font-semibold">Copy 1 + Copy 2 (Inferred Knowledge)</span> strictly inside this local session. Locking the vault drops back to Normal Mode.
              </div>

              <div>
                <label htmlFor="sensitive-passphrase" className="block text-xs font-semibold text-slate-800 mb-1.5">
                  1. Vault Passphrase
                </label>
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    id="sensitive-passphrase"
                    type="password"
                    required
                    autoFocus
                    autoComplete="off"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="word-word-word-word-word-word"
                    className="w-full rounded-xl glass-input pl-9 pr-3.5 py-2.5 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sensitive-totp" className="block text-xs font-semibold text-slate-800 mb-1.5">
                  2. 6-Digit Authenticator Code
                </label>
                <div className="relative">
                  <Smartphone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    id="sensitive-totp"
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit code"
                    className="w-full rounded-xl glass-input pl-9 pr-3.5 py-2.5 text-sm font-mono tracking-widest"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50/75 border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Stay in Normal Mode
                </button>
                <button
                  type="submit"
                  disabled={busy || !passphrase.trim() || totpCode.length !== 6}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{busy ? 'Verifying 2FA...' : 'Unlock Sensitive Mode'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
