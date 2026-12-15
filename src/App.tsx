import { useState } from 'react';
import { AuthVaultScreen } from './components/AuthVaultScreen';
import { OneTimeProfileSetup } from './components/OneTimeProfileSetup';
import { PlannerWorkspace } from './components/PlannerWorkspace';
import { EncryptedVaultPayload } from './types/planner';
import { ProfileDraftState } from './types/profile';
import { deleteVaultOnServer, logoutVaultOnServer, saveVaultToServer } from './utils/gatewayApi';
import { reencryptVaultBlobWithMasterKey, WrappedVaultBlob } from './utils/vaultCrypto';

interface ActiveSession {
  token: string;
  username: string;
  masterKey: CryptoKey;
  vaultBlob: WrappedVaultBlob;
  payload: EncryptedVaultPayload;
}

export default function App() {
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [savingVault, setSavingVault] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const persistEncryptedPayload = async (nextPayload: EncryptedVaultPayload) => {
    if (!session) return;
    setSavingVault(true);
    try {
      const nextBlob = await reencryptVaultBlobWithMasterKey(
        session.vaultBlob,
        session.masterKey,
        nextPayload,
      );
      await saveVaultToServer(session.token, nextBlob);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              vaultBlob: nextBlob,
              payload: nextPayload,
            }
          : null,
      );
    } finally {
      setSavingVault(false);
    }
  };

  const handleCompleteOneTimeProfile = async (profile: ProfileDraftState) => {
    if (!session) return;
    setSetupError(null);
    try {
      await persistEncryptedPayload({
        ...session.payload,
        profileCompleted: true,
        profile,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Failed to encrypt and save profile.');
    }
  };

  const handleLockVault = () => {
    if (session) {
      void logoutVaultOnServer(session.token);
    }
    setSession(null);
    setSetupError(null);
  };

  const handleDeleteVault = async (passphrase: string) => {
    if (!session) return;
    await deleteVaultOnServer(session.token, passphrase);
    try {
      localStorage.removeItem('fresh_breath_profile_prototype_v1');
      localStorage.removeItem('fresh_breath_profile_prototype_v2');
    } catch {
      // Ignore storage access issues
    }
    setSession(null);
    setSetupError(null);
  };

  if (!session) {
    return <AuthVaultScreen onAuthenticated={(nextSession) => setSession(nextSession)} />;
  }

  if (!session.payload.profileCompleted) {
    return (
      <OneTimeProfileSetup
        username={session.username}
        initialProfile={session.payload.profile}
        saving={savingVault}
        error={setupError}
        onCompleteAndEncrypt={handleCompleteOneTimeProfile}
      />
    );
  }

  return (
    <PlannerWorkspace
      token={session.token}
      username={session.username}
      payload={session.payload}
      vaultBlob={session.vaultBlob}
      savingVault={savingVault}
      onUpdatePayload={persistEncryptedPayload}
      onLockVault={handleLockVault}
      onDeleteVault={handleDeleteVault}
    />
  );
}
