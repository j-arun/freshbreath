import React, { useEffect, useState } from 'react';
import { Lock, KeyRound, Copy, Check, RefreshCw, ShieldCheck, ArrowRight, BookOpen, FlaskConical } from 'lucide-react';
import { SetupGuideModal } from './SetupGuide';
import { DEFAULT_AVATAR_PRESET, ProfileAvatarPicker } from './ProfileAvatarPicker';
import { EMPTY_INFERRED_PROFILE } from '../utils/inferredProfile';
import { EMPTY_PROFILE_DRAFT } from '../utils/profileDefaults';
import { createDefaultOutboundProviders } from '../utils/outboundProviders';
import { EncryptedVaultPayload } from '../types/planner';
import {
  createEncryptedVaultBlob,
  createEphemeralTestVaultBlob,
  generateMemorablePassphrase,
  unlockEncryptedVaultBlob,
  WrappedVaultBlob,
} from '../utils/vaultCrypto';
import {
  createVaultOnServer,
  fetchVaultStatus,
  loginVaultOnServer,
} from '../utils/gatewayApi';

import { TEST_SANDBOX_STORAGE_KEY, type AppRunMode } from '../App';

interface AuthVaultScreenProps {
  appMode: AppRunMode;
  onChangeAppMode: (mode: AppRunMode) => void;
  onAuthenticated: (session: {
    token: string;
    username: string;
    masterKey: CryptoKey;
    totpEnabled: boolean;
    vaultBlob: WrappedVaultBlob;
    payload: EncryptedVaultPayload;
    isTestSandbox?: boolean;
  }) => void;
}

export const AuthVaultScreen: React.FC<AuthVaultScreenProps> = ({
  appMode,
  onChangeAppMode,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'create'>('create');
  const [knownUsernames, setKnownUsernames] = useState<string[]>([]);
  const [checkingStatus, setCheckingStatus] = useState(true);

  // Create vault state
  const [createStep, setCreateStep] = useState<'credentials' | 'passphrases'>('credentials');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newAvatarPreset, setNewAvatarPreset] = useState<string>(DEFAULT_AVATAR_PRESET);
  const [newAvatarDataUrl, setNewAvatarDataUrl] = useState<string | undefined>(undefined);
  const [passphrase1, setPassphrase1] = useState('');
  const [passphrase2, setPassphrase2] = useState('');
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [copiedSlot, setCopiedSlot] = useState<1 | 2 | null>(null);

  // Login state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassphrase, setLoginPassphrase] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    fetchVaultStatus()
      .then((status) => {
        setKnownUsernames(status.usernames);
        if (status.hasAnyVault) {
          setMode('login');
          if (status.usernames.length === 1) {
            setLoginUsername(status.usernames[0]);
          }
        } else {
          setMode('create');
        }
      })
      .catch(() => {
        // Stay on create screen if status probe fails
      })
      .finally(() => setCheckingStatus(false));
  }, []);

  const handleGeneratePassphrases = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUser = newUsername.trim().toLowerCase();
    if (!/^[a-z0-9_-]{3,32}$/.test(cleanUser)) {
      setError('Username must be 3–32 characters using letters, numbers, underscores, or hyphens.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Please choose a setup password of at least 6 characters.');
      return;
    }
    if (knownUsernames.includes(cleanUser)) {
      setError('This username already has an encrypted vault. Switch to Log In with your passphrase.');
      return;
    }
    setPassphrase1(generateMemorablePassphrase(6));
    setPassphrase2(generateMemorablePassphrase(6));
    setSavedConfirmed(false);
    setCreateStep('passphrases');
  };

  const handleRegeneratePassphrases = () => {
    setPassphrase1(generateMemorablePassphrase(6));
    setPassphrase2(generateMemorablePassphrase(6));
    setSavedConfirmed(false);
  };

  const handleCopy = async (slot: 1 | 2, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedSlot(slot);
      setTimeout(() => setCopiedSlot(null), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  const handleCompleteCreate = async () => {
    if (!savedConfirmed) {
      setError('Please confirm that you have saved your passphrases externally before continuing.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const cleanUser = newUsername.trim().toLowerCase();
      const now = new Date().toISOString();
      const initialPayload: EncryptedVaultPayload = {
        version: 1,
        username: cleanUser,
        profileCompleted: true,
        avatarPreset: newAvatarPreset,
        avatarDataUrl: newAvatarDataUrl,
        profile: EMPTY_PROFILE_DRAFT(),
        inferredProfile: EMPTY_INFERRED_PROFILE(),
        inferredWeeklyVersions: [],
        challenges: [],
        localLlmConfig: {
          providerType: 'ollama',
          baseUrl: 'http://localhost:11434',
          model: 'llama3.2',
        },
        outboundProviders: createDefaultOutboundProviders(),
        updatedAt: now,
      };

      const { blob, masterKey } = await createEncryptedVaultBlob(
        initialPayload,
        passphrase1,
        passphrase2,
      );

      const created = await createVaultOnServer({
        username: cleanUser,
        password: newPassword,
        passphrase1,
        passphrase2,
        vaultBlob: blob,
      });

      onAuthenticated({
        token: created.token,
        username: created.username,
        masterKey,
        totpEnabled: false,
        vaultBlob: blob,
        payload: initialPayload,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create encrypted vault.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!loginUsername.trim() || !loginPassphrase.trim()) {
      setError('Enter both your username and one of your generated passphrases.');
      return;
    }
    setLoading(true);
    try {
      const res = await loginVaultOnServer({
        username: loginUsername.trim().toLowerCase(),
        passphrase: loginPassphrase.trim(),
      });
      const unlocked = await unlockEncryptedVaultBlob(
        res.vaultBlob,
        loginPassphrase.trim(),
        res.slotUsed,
      );

      onAuthenticated({
        token: res.token,
        username: res.username,
        masterKey: unlocked.masterKey,
        totpEnabled: res.totpEnabled,
        vaultBlob: res.vaultBlob,
        payload: unlocked.payload,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock encrypted vault.');
    } finally {
      setLoading(false);
    }
  };

  const handleEnterTestMode = async () => {
    setError(null);
    setLoading(true);
    try {
      let sandboxPayload: EncryptedVaultPayload | null = null;
      try {
        const raw = localStorage.getItem(TEST_SANDBOX_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<EncryptedVaultPayload>;
          if (parsed && Array.isArray(parsed.challenges) && parsed.profile) {
            sandboxPayload = {
              version: 1,
              username: 'test_sandbox',
              profileCompleted: true,
              avatarPreset: typeof parsed.avatarPreset === 'string' ? parsed.avatarPreset : DEFAULT_AVATAR_PRESET,
              avatarDataUrl: typeof parsed.avatarDataUrl === 'string' ? parsed.avatarDataUrl : undefined,
              profile: parsed.profile,
              inferredProfile: parsed.inferredProfile ?? EMPTY_INFERRED_PROFILE(),
              inferredWeeklyVersions: Array.isArray(parsed.inferredWeeklyVersions)
                ? parsed.inferredWeeklyVersions
                : [],
              challenges: parsed.challenges,
              privateCoachNotes: Array.isArray(parsed.privateCoachNotes)
                ? parsed.privateCoachNotes
                : [],
              localLlmConfig: parsed.localLlmConfig ?? {
                providerType: 'ollama',
                baseUrl: 'http://localhost:11434',
                model: 'llama3.2',
              },
              outboundProviders:
                Array.isArray(parsed.outboundProviders) && parsed.outboundProviders.length > 0
                  ? parsed.outboundProviders
                  : createDefaultOutboundProviders(),
              updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
            };
          }
        }
      } catch {
        sandboxPayload = null;
      }

      if (!sandboxPayload) {
        sandboxPayload = {
          version: 1,
          username: 'test_sandbox',
          profileCompleted: true,
          avatarPreset: DEFAULT_AVATAR_PRESET,
          profile: EMPTY_PROFILE_DRAFT(),
          inferredProfile: EMPTY_INFERRED_PROFILE(),
          inferredWeeklyVersions: [],
          challenges: [],
          privateCoachNotes: [],
          localLlmConfig: {
            providerType: 'ollama',
            baseUrl: 'http://localhost:11434',
            model: 'llama3.2',
          },
          outboundProviders: createDefaultOutboundProviders(),
          updatedAt: new Date().toISOString(),
        };
      }

      const { blob, masterKey } = await createEphemeralTestVaultBlob(sandboxPayload);
      onAuthenticated({
        token: 'test-sandbox',
        username: 'test_sandbox',
        masterKey,
        totpEnabled: false,
        vaultBlob: blob,
        payload: sandboxPayload,
        isTestSandbox: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Test Mode sandbox.');
    } finally {
      setLoading(false);
    }
  };

  const modeSwitchBar = (
    <div className="pt-4 mt-1 border-t border-slate-200/75 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">Application Mode</span>
        <div
          role="group"
          aria-label="Application Mode"
          className="inline-flex items-center gap-1 p-1 rounded-xl glass-subpanel"
        >
          <button
            type="button"
            aria-pressed={appMode === 'test'}
            onClick={() => {
              onChangeAppMode('test');
              setError(null);
            }}
            className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              appMode === 'test'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Test
          </button>
          <button
            type="button"
            aria-pressed={appMode === 'dev'}
            onClick={() => {
              onChangeAppMode('dev');
              setError(null);
            }}
            className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              appMode === 'dev'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dev
          </button>
        </div>
      </div>
      <p className="text-[11px] text-slate-600 leading-relaxed">
        {appMode === 'test'
          ? 'Test Mode skips the passphrase and opens a local copy-paste sandbox (no cloud API calls).'
          : 'Dev Mode unlocks your encrypted vault with your passphrase and sends OTP-approved prompts to Gemini or Claude.'}
      </p>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <header className="glass-header px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Fresh Breath
          </span>
          <div className="flex items-center gap-2.5">
            {appMode !== 'test' && (
              <div className="flex items-center gap-1 p-1 glass-subpanel rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white/90 text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Passphrase Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('create');
                    setCreateStep('credentials');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'create'
                      ? 'bg-white/90 text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  First-Time Setup
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-900 glass-subpanel hover:bg-white/85 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Setup Guide</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-lg glass-panel rounded-2xl p-6 sm:p-8">
          {appMode === 'test' ? (
            <div className="flex flex-col gap-5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 mb-2">
                  <FlaskConical className="w-4 h-4" aria-hidden="true" />
                  <span>Test Mode · No Passphrase Required</span>
                </div>
                <h1 className="text-xl font-bold text-slate-900 text-balance">
                  Enter Test Mode sandbox
                </h1>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Jump straight into Fresh Breath to test templates, copy-paste escalation prompts, and quick-read cards. Everything stays in your browser&apos;s local sandbox and never touches your encrypted Dev vaults.
                </p>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleEnterTestMode()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <span>{loading ? 'Opening Sandbox...' : 'Enter Test Mode'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              {modeSwitchBar}
            </div>
          ) : checkingStatus ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Checking local encrypted vault status...
            </div>
          ) : mode === 'create' ? (
            createStep === 'credentials' ? (
              <form onSubmit={handleGeneratePassphrases} className="flex flex-col gap-5">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 mb-2">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Simple Account Setup</span>
                  </div>
                  <h1 className="text-xl font-bold text-slate-900 text-balance">
                    Pick a username, passphrase &amp; icon
                  </h1>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    No personal questionnaire required — just create your username, choose a small round icon for the workspace corner, and save your generated passphrase.
                  </p>
                </div>

                <div className="flex flex-col gap-3.5">
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Small Round Icon (changeable in Settings)
                    </span>
                    <ProfileAvatarPicker
                      compact
                      avatarPreset={newAvatarPreset}
                      avatarDataUrl={newAvatarDataUrl}
                      username={newUsername.trim() || undefined}
                      onChange={({ avatarPreset, avatarDataUrl }) => {
                        setNewAvatarPreset(avatarPreset || DEFAULT_AVATAR_PRESET);
                        setNewAvatarDataUrl(avatarDataUrl);
                      }}
                    />
                  </div>

                  <div>
                    <label htmlFor="setup-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Username
                    </label>
                    <input
                      id="setup-username"
                      type="text"
                      required
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value)}
                      placeholder="e.g., arvind_fb"
                      className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="setup-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Setup Password
                    </label>
                    <input
                      id="setup-password"
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  <span>Generate My Two Passphrases</span>
                </button>

                {modeSwitchBar}
              </form>
            ) : (
              <div className="flex flex-col gap-5">
                <div>
                  <div className="text-xs font-medium text-amber-800 mb-1.5">
                    Save These Passphrases Now · Shown Once
                  </div>
                  <h1 className="text-xl font-bold text-slate-900 text-balance">
                    Your generated Fresh Breath passphrases
                  </h1>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Copy one or both passphrases into your email or password vault. Either passphrase can unlock your <span className="font-mono text-xs text-slate-800">AES-256-GCM</span> encrypted profile file on future logins.
                  </p>
                </div>

                <div className="flex flex-col gap-3">
                  {[
                    { slot: 1 as const, label: 'Primary Passphrase', val: passphrase1 },
                    { slot: 2 as const, label: 'Backup Passphrase', val: passphrase2 },
                  ].map((item) => (
                    <div
                      key={item.slot}
                      className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">{item.label}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(item.slot, item.val)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:text-teal-900 cursor-pointer"
                        >
                          {copiedSlot === item.slot ? (
                            <>
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <code className="font-mono text-sm font-medium text-slate-900 break-all select-all">
                        {item.val}
                      </code>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleRegeneratePassphrases}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Regenerate passphrases</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCreateStep('credentials')}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Back
                  </button>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={savedConfirmed}
                    onChange={(e) => setSavedConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span>
                    I have copied and stored at least one passphrase safely. I understand my encrypted profile cannot be read without it.
                  </span>
                </label>

                {error && (
                  <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  disabled={loading || !savedConfirmed}
                  onClick={handleCompleteCreate}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  <span>{loading ? 'Encrypting & Creating Vault...' : 'Create Encrypted Vault & Continue'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )
          ) : (
            <form onSubmit={handleLogin} className="flex flex-col gap-5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 mb-2">
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>Encrypted Vault Unlock</span>
                </div>
                <h1 className="text-xl font-bold text-slate-900 text-balance">
                  Unlock Fresh Breath with your passphrase
                </h1>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Enter your username and either of your generated passphrases to decrypt your profile and workspace into memory.
                </p>
              </div>

              <div className="flex flex-col gap-3.5">
                <div>
                  <label htmlFor="login-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Username
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    required
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    placeholder="Your username"
                    className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                  />
                  {knownUsernames.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span>Existing vaults:</span>
                      {knownUsernames.map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setLoginUsername(u)}
                          className="font-mono text-teal-800 hover:underline cursor-pointer"
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="login-passphrase" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Generated Passphrase
                  </label>
                  <input
                    id="login-passphrase"
                    type="password"
                    required
                    value={loginPassphrase}
                    onChange={(e) => setLoginPassphrase(e.target.value)}
                    placeholder="word-word-word-word-word-word"
                    className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>{loading ? 'Decrypting Vault...' : 'Unlock & Enter Fresh Breath'}</span>
              </button>

              {modeSwitchBar}
            </form>
          )}
        </div>
      </main>
      <SetupGuideModal open={showGuide} onClose={() => setShowGuide(false)} />
    </div>
  );
};
