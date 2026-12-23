import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthVaultScreen } from './components/AuthVaultScreen';
import { GeometricFanBackdrop } from './components/GeometricFanBackdrop';
import { OneTimeProfileSetup } from './components/OneTimeProfileSetup';
import { PlannerWorkspace } from './components/PlannerWorkspace';
import { EncryptedVaultPayload } from './types/planner';
import {
  InferredProfileState,
  InferredWeeklyVersion,
  ProfileDraftState,
} from './types/profile';
import {
  deleteTestSandboxOnServer,
  deleteVaultOnServer,
  logoutVaultOnServer,
  saveTestSandboxToServer,
  saveVaultToServer,
} from './utils/gatewayApi';
import { reencryptVaultBlobWithMasterKey, WrappedVaultBlob } from './utils/vaultCrypto';

interface ActiveSession {
  token: string;
  username: string;
  masterKey: CryptoKey;
  totpEnabled: boolean;
  vaultBlob: WrappedVaultBlob;
  payload: EncryptedVaultPayload;
  isTestSandbox?: boolean;
}

export type PayloadUpdater =
  | EncryptedVaultPayload
  | ((prev: EncryptedVaultPayload) => EncryptedVaultPayload);

export type AppRunMode = 'dev' | 'test';
export type AppThemeId = 'sky-breeze' | 'mono' | 'mist-teal';

export interface LocalBackgroundImage {
  filename: string;
  label: string;
  url: string;
}

export interface LocalBackgroundsState {
  checked: boolean;
  loading: boolean;
  folderFound: boolean;
  folderName: string | null;
  images: LocalBackgroundImage[];
}

export interface BackgroundPref {
  mode: 'transparent' | 'image';
  filename: string | null;
  opacity: number;
}

const APP_MODE_STORAGE_KEY = 'fresh_breath_app_mode_v1';
const APP_THEME_STORAGE_KEY = 'fresh_breath_theme_v1';
const BG_PREF_STORAGE_KEY = 'fresh_breath_bg_pref_v1';
export const TEST_SANDBOX_STORAGE_KEY = 'fresh_breath_test_sandbox_v1';

function readInitialAppTheme(): AppThemeId {
  try {
    const raw = localStorage.getItem(APP_THEME_STORAGE_KEY);
    if (raw === 'sky-breeze' || raw === 'mono' || raw === 'mist-teal') return raw;
    return 'sky-breeze';
  } catch {
    return 'sky-breeze';
  }
}

function readInitialAppMode(): AppRunMode {
  try {
    const raw = localStorage.getItem(APP_MODE_STORAGE_KEY);
    if (raw === 'dev' || raw === 'test') return raw;
    return 'dev';
  } catch {
    return 'dev';
  }
}

function readInitialBackgroundPref(): BackgroundPref {
  try {
    const raw = localStorage.getItem(BG_PREF_STORAGE_KEY);
    if (!raw) return { mode: 'transparent', filename: null, opacity: 0.24 };
    const parsed = JSON.parse(raw) as Partial<BackgroundPref>;
    const mode = parsed.mode === 'image' ? 'image' : 'transparent';
    const filename = typeof parsed.filename === 'string' && parsed.filename.trim() ? parsed.filename : null;
    const opacity =
      typeof parsed.opacity === 'number' && Number.isFinite(parsed.opacity)
        ? Math.max(0.08, Math.min(0.45, parsed.opacity))
        : 0.24;
    return { mode, filename, opacity };
  } catch {
    return { mode: 'transparent', filename: null, opacity: 0.24 };
  }
}

export default function App() {
  const [appMode, setAppMode] = useState<AppRunMode>(readInitialAppMode);
  const [appTheme, setAppTheme] = useState<AppThemeId>(readInitialAppTheme);
  const [backgroundPref, setBackgroundPref] = useState<BackgroundPref>(readInitialBackgroundPref);
  const [localBackgrounds, setLocalBackgrounds] = useState<LocalBackgroundsState>({
    checked: false,
    loading: false,
    folderFound: false,
    folderName: null,
    images: [],
  });
  const [session, setSession] = useState<ActiveSession | null>(null);
  const sessionRef = useRef<ActiveSession | null>(null);
  sessionRef.current = session;

  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [savingVault, setSavingVault] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  const handleChangeAppMode = (nextMode: AppRunMode) => {
    setAppMode(nextMode);
    try {
      localStorage.setItem(APP_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage access issues
    }
  };

  const handleChangeAppTheme = (nextTheme: AppThemeId) => {
    setAppTheme(nextTheme);
    try {
      localStorage.setItem(APP_THEME_STORAGE_KEY, nextTheme);
    } catch {
      // Ignore storage access issues
    }
  };

  const handleChangeBackgroundPref = (next: BackgroundPref) => {
    const normalized: BackgroundPref = {
      mode: next.mode,
      filename: next.filename,
      opacity: Math.max(0.08, Math.min(0.45, next.opacity)),
    };
    setBackgroundPref(normalized);
    try {
      localStorage.setItem(BG_PREF_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage access issues
    }
  };

  const refreshLocalBackgrounds = useCallback(async () => {
    setLocalBackgrounds((prev) => ({ ...prev, loading: true }));
    try {
      const resp = await fetch('/api/local-backgrounds', { cache: 'no-store' });
      if (!resp.ok) throw new Error('Unavailable');
      const data = (await resp.json()) as {
        folderFound?: boolean;
        folderName?: string | null;
        images?: LocalBackgroundImage[];
      };
      const images = Array.isArray(data.images) ? data.images : [];
      setLocalBackgrounds({
        checked: true,
        loading: false,
        folderFound: Boolean(data.folderFound),
        folderName: typeof data.folderName === 'string' ? data.folderName : null,
        images,
      });
    } catch {
      setLocalBackgrounds({
        checked: true,
        loading: false,
        folderFound: false,
        folderName: null,
        images: [],
      });
    }
  }, []);

  useEffect(() => {
    void refreshLocalBackgrounds();
  }, [refreshLocalBackgrounds]);

  const activeBgImage =
    backgroundPref.mode === 'image' && localBackgrounds.folderFound && localBackgrounds.images.length > 0
      ? localBackgrounds.images.find((img) => img.filename === backgroundPref.filename) ??
        localBackgrounds.images[0]
      : null;

  const persistEncryptedPayload = (nextOrUpdater: PayloadUpdater): Promise<void> => {
    const task = writeQueueRef.current.then(async () => {
      const current = sessionRef.current;
      if (!current) return;
      setSavingVault(true);
      setSaveError(null);
      try {
        const nextPayload =
          typeof nextOrUpdater === 'function' ? nextOrUpdater(current.payload) : nextOrUpdater;
        const nextBlob = await reencryptVaultBlobWithMasterKey(
          current.vaultBlob,
          current.masterKey,
          nextPayload,
        );
        if (current.isTestSandbox) {
          await saveTestSandboxToServer(nextPayload);
          try {
            localStorage.setItem(TEST_SANDBOX_STORAGE_KEY, JSON.stringify(nextPayload));
          } catch {
            // Browser localStorage is only a secondary mirror; disk save already succeeded
          }
        } else {
          await saveVaultToServer(current.token, nextBlob);
        }
        const updatedSession: ActiveSession = {
          ...current,
          vaultBlob: nextBlob,
          payload: nextPayload,
        };
        sessionRef.current = updatedSession;
        setSession(updatedSession);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not save your latest changes to local disk.';
        setSaveError(msg);
        throw err;
      } finally {
        setSavingVault(false);
      }
    });

    writeQueueRef.current = task.catch(() => {});
    return task;
  };

  const handleCompleteOneTimeProfile = async (
    profile: ProfileDraftState,
    importedExtras?: {
      inferredProfile?: InferredProfileState;
      inferredWeeklyVersions?: InferredWeeklyVersion[];
    },
  ) => {
    if (!sessionRef.current) return;
    setSetupError(null);
    try {
      await persistEncryptedPayload((prev) => ({
        ...prev,
        profileCompleted: true,
        profile,
        ...(importedExtras?.inferredProfile ? { inferredProfile: importedExtras.inferredProfile } : {}),
        ...(importedExtras?.inferredWeeklyVersions
          ? { inferredWeeklyVersions: importedExtras.inferredWeeklyVersions }
          : {}),
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Failed to encrypt and save profile.');
    }
  };

  const handleTotpEnrolled = () => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev, totpEnabled: true };
      sessionRef.current = next;
      return next;
    });
  };

  const handleLockVault = () => {
    if (sessionRef.current && !sessionRef.current.isTestSandbox) {
      void logoutVaultOnServer(sessionRef.current.token);
    }
    sessionRef.current = null;
    setSession(null);
    setSetupError(null);
  };

  const handleDeleteVault = async (code: string) => {
    const current = sessionRef.current;
    if (!current) return;
    if (current.isTestSandbox) {
      await deleteTestSandboxOnServer();
      try {
        localStorage.removeItem(TEST_SANDBOX_STORAGE_KEY);
      } catch {
        // Ignore storage access issues
      }
      sessionRef.current = null;
      setSession(null);
      setSetupError(null);
      setSaveError(null);
      return;
    }
    await deleteVaultOnServer(current.token, code);
    try {
      localStorage.removeItem('fresh_breath_profile_prototype_v1');
      localStorage.removeItem('fresh_breath_profile_prototype_v2');
    } catch {
      // Ignore storage access issues
    }
    sessionRef.current = null;
    setSession(null);
    setSetupError(null);
  };

  return (
    <div data-app-mode={appMode} data-theme={appTheme} className="relative min-h-screen flex flex-col">
      <GeometricFanBackdrop
        appMode={appMode}
        appTheme={appTheme}
        customImageUrl={activeBgImage?.url ?? null}
        customImageOpacity={backgroundPref.opacity}
      />
      <div className="relative z-10 min-h-screen flex flex-col">
        {saveError && (
          <div
            role="alert"
            className="mx-4 mt-3 rounded-xl bg-red-50/90 border border-red-200 px-4 py-2.5 text-xs text-red-900 flex items-center justify-between gap-3 shadow-xs"
          >
            <span>
              <strong className="font-semibold">Save failed:</strong> {saveError}
            </span>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="text-red-800 hover:text-red-950 font-semibold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {!session ? (
          <AuthVaultScreen
            appMode={appMode}
            onChangeAppMode={handleChangeAppMode}
            onAuthenticated={(nextSession) => {
              sessionRef.current = nextSession;
              setSession(nextSession);
            }}
          />
        ) : !session.payload.profileCompleted ? (
          <OneTimeProfileSetup
            token={session.token}
            username={session.username}
            totpEnabled={session.totpEnabled}
            initialProfile={session.payload.profile}
            saving={savingVault}
            error={setupError}
            onTotpEnrolled={handleTotpEnrolled}
            onCompleteAndEncrypt={handleCompleteOneTimeProfile}
            onLogout={handleLockVault}
          />
        ) : (
          <PlannerWorkspace
            token={session.token}
            username={session.username}
            masterKey={session.masterKey}
            totpEnabled={session.totpEnabled}
            appMode={appMode}
            appTheme={appTheme}
            onChangeAppTheme={handleChangeAppTheme}
            payload={session.payload}
            vaultBlob={session.vaultBlob}
            savingVault={savingVault}
            onTotpEnrolled={handleTotpEnrolled}
            onUpdatePayload={persistEncryptedPayload}
            onLockVault={handleLockVault}
            onDeleteVault={handleDeleteVault}
          />
        )}
      </div>
    </div>
  );
}
