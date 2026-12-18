import {
  AdapterTestResult,
  GroundingLink,
  OutboundProviderEndpointConfig,
  OutboundProviderId,
} from '../types/planner';
import { WrappedVaultBlob } from './vaultCrypto';

export interface VaultStatusResponse {
  hasAnyVault: boolean;
  userExists: boolean;
  usernames: string[];
}

export async function fetchVaultStatus(username?: string): Promise<VaultStatusResponse> {
  const qs = username ? `?username=${encodeURIComponent(username)}` : '';
  const res = await fetch(`/api/vault/status${qs}`);
  if (!res.ok) {
    throw new Error('Could not check encrypted vault status.');
  }
  return res.json() as Promise<VaultStatusResponse>;
}

export async function createVaultOnServer(params: {
  username: string;
  password: string;
  passphrase1: string;
  passphrase2: string;
  vaultBlob: WrappedVaultBlob;
}): Promise<{ token: string; username: string; vaultFileName: string }> {
  const res = await fetch('/api/vault/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    error?: string;
    token?: string;
    username?: string;
    vaultFileName?: string;
  };
  if (!res.ok || !data.token || !data.username) {
    throw new Error(data.error || 'Failed to create encrypted vault.');
  }
  return {
    token: data.token,
    username: data.username,
    vaultFileName: data.vaultFileName || `${data.username}.fbvault.json`,
  };
}

export async function loginVaultOnServer(params: {
  username: string;
  passphrase: string;
}): Promise<{
  token: string;
  username: string;
  slotUsed: 1 | 2;
  vaultBlob: WrappedVaultBlob;
  updatedAt: string;
}> {
  const res = await fetch('/api/vault/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    error?: string;
    token?: string;
    username?: string;
    slotUsed?: 1 | 2;
    vaultBlob?: WrappedVaultBlob;
    updatedAt?: string;
  };
  if (!res.ok || !data.token || !data.vaultBlob || !data.username) {
    throw new Error(data.error || 'Login failed. Verify your username and passphrase.');
  }
  return {
    token: data.token,
    username: data.username,
    slotUsed: data.slotUsed ?? 1,
    vaultBlob: data.vaultBlob,
    updatedAt: data.updatedAt ?? new Date().toISOString(),
  };
}

export async function saveVaultToServer(
  token: string,
  vaultBlob: WrappedVaultBlob,
): Promise<{ updatedAt: string }> {
  const res = await fetch('/api/vault', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ vaultBlob }),
  });
  const data = (await res.json()) as { error?: string; updatedAt?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to persist encrypted vault.');
  }
  return { updatedAt: data.updatedAt ?? new Date().toISOString() };
}

export async function logoutVaultOnServer(token: string): Promise<void> {
  await fetch('/api/vault/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

export async function deleteVaultOnServer(token: string, passphrase: string): Promise<void> {
  const res = await fetch('/api/vault', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ passphrase }),
  });
  const data = (await res.json()) as { error?: string; deleted?: boolean };
  if (!res.ok || !data.deleted) {
    throw new Error(data.error || 'Could not delete profile and encrypted vault.');
  }
}

export async function verifyPassphraseOnServer(token: string, passphrase: string): Promise<void> {
  const res = await fetch('/api/vault/verify-passphrase', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ passphrase }),
  });
  const data = (await res.json()) as { error?: string; verified?: boolean };
  if (!res.ok || !data.verified) {
    throw new Error(data.error || 'Invalid passphrase.');
  }
}

export async function testOutboundAdapter(
  token: string,
  params: {
    provider: OutboundProviderId;
    config: OutboundProviderEndpointConfig;
    apiKey?: string;
  },
): Promise<AdapterTestResult> {
  const res = await fetch('/api/gateway/test-adapter', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      provider: params.provider,
      config: {
        endpointUrl: params.config.endpointUrl,
        model: params.config.model,
        useSearchGrounding: params.config.useSearchGrounding,
      },
      apiKey: params.apiKey?.trim() || undefined,
    }),
  });
  const data = (await res.json()) as Partial<AdapterTestResult> & { error?: string };
  if (!res.ok && !data.message) {
    throw new Error(data.error || `Failed to test ${params.provider} adapter.`);
  }
  return {
    ok: Boolean(data.ok),
    provider: data.provider ?? params.provider,
    adapter: data.adapter ?? params.provider,
    model: data.model ?? params.config.model,
    targetRoute: data.targetRoute,
    latencyMs: data.latencyMs ?? 0,
    message: data.message ?? data.error ?? 'Adapter test completed.',
    sampleOutput: data.sampleOutput,
    testedAt: data.testedAt ?? new Date().toISOString(),
  };
}

export async function escalateToSuperiorThought(
  token: string,
  params: {
    provider: OutboundProviderId;
    passphrase: string;
    exactPrompt: string;
    mitmApproved: boolean;
    providerConfig: OutboundProviderEndpointConfig;
    apiKey?: string;
  },
): Promise<{
  provider: OutboundProviderId;
  adapter: string;
  text: string;
  groundingLinks: GroundingLink[];
}> {
  const res = await fetch('/api/gateway/escalate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      provider: params.provider,
      passphrase: params.passphrase,
      exactPrompt: params.exactPrompt,
      mitmApproved: params.mitmApproved,
      providerConfig: {
        endpointUrl: params.providerConfig.endpointUrl,
        model: params.providerConfig.model,
        useSearchGrounding: params.providerConfig.useSearchGrounding,
      },
      apiKey: params.apiKey?.trim() || undefined,
    }),
  });
  const data = (await res.json()) as {
    error?: string;
    provider?: OutboundProviderId;
    adapter?: string;
    text?: string;
    groundingLinks?: GroundingLink[];
  };
  if (!res.ok) {
    throw new Error(data.error || 'Outbound gateway escalation failed.');
  }
  return {
    provider: data.provider ?? params.provider,
    adapter: data.adapter ?? params.provider,
    text: data.text ?? '',
    groundingLinks: Array.isArray(data.groundingLinks) ? data.groundingLinks : [],
  };
}
