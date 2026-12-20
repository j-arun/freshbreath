import { useRef, useState } from 'react';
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
import { deleteVaultOnServer, logoutVaultOnServer, saveVaultToServer } from './utils/gatewayApi';
import { reencryptVaultBlobWithMasterKey, WrappedVaultBlob } from './utils/vaultCrypto';

interface ActiveSession {
  token: string;
  username: string;
  masterKey: CryptoKey;
  totpEnabled: boolean;
  vaultBlob: WrappedVaultBlob;
  payload: EncryptedVaultPayload;
}

export type PayloadUpdater =
  | EncryptedVaultPayload
  | ((prev: EncryptedVaultPayload) => EncryptedVaultPayload);

export type AppRunMode = 'prod' | 'dev' | 'test';

const APP_MODE_STORAGE_KEY = 'fresh_breath_app_mode_v1';

function readInitialAppMode(): AppRunMode {
  try {
    const raw = localStorage.getItem(APP_MODE_STORAGE_KEY);
    if (raw === 'prod' || raw === 'dev' || raw === 'test') return raw;
    return 'dev';
  } catch {
    return 'dev';
  }
}

export default function App() {
  const [appMode, setAppMode] = useState<AppRunMode>(readInitialAppMode);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const sessionRef = useRef<ActiveSession | null>(null);
  sessionRef.current = session;

  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [savingVault, setSavingVault] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const handleChangeAppMode = (nextMode: AppRunMode) => {
    setAppMode(nextMode);
    try {
      localStorage.setItem(APP_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage access issues
    }
  };

  const persistEncryptedPayload = (nextOrUpdater: PayloadUpdater): Promise<void> => {
    const task = writeQueueRef.current.then(async () => {
      const current = sessionRef.current;
      if (!current) return;
      setSavingVault(true);
      try {
        const nextPayload =
          typeof nextOrUpdater === 'function' ? nextOrUpdater(current.payload) : nextOrUpdater;
        const nextBlob = await reencryptVaultBlobWithMasterKey(
          current.vaultBlob,
          current.masterKey,
          nextPayload,
        );
        await saveVaultToServer(current.token, nextBlob);
        const updatedSession: ActiveSession = {
          ...current,
          vaultBlob: nextBlob,
          payload: nextPayload,
        };
        sessionRef.current = updatedSession;
        setSession(updatedSession);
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
    if (sessionRef.current) {
      void logoutVaultOnServer(sessionRef.current.token);
    }
    sessionRef.current = null;
    setSession(null);
    setSetupError(null);
  };

  const handleDeleteVault = async (code: string) => {
    const current = sessionRef.current;
    if (!current) return;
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
    <div data-app-mode={appMode} className="relative min-h-screen flex flex-col">
      <GeometricFanBackdrop appMode={appMode} />
      <div className="relative z-10 min-h-screen flex flex-col">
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
