import {
  AdapterTestResult,
  GroundingLink,
  OutboundProviderEndpointConfig,
  OutboundProviderId,
} from '../types/planner';
import { WrappedPendingQueueBlob, WrappedVaultBlob } from './vaultCrypto';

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
  totpEnabled: boolean;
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
    totpEnabled?: boolean;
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
    totpEnabled: Boolean(data.totpEnabled),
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

export async function fetchTestSandboxFromServer(): Promise<{
  exists: boolean;
  payload: unknown | null;
  updatedAt?: string;
}> {
  const res = await fetch('/api/test-sandbox', { cache: 'no-store' });
  const data = (await res.json()) as {
    error?: string;
    exists?: boolean;
    payload?: unknown;
    updatedAt?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Could not load saved Test Mode threads from disk.');
  }
  return {
    exists: Boolean(data.exists),
    payload: data.payload ?? null,
    updatedAt: data.updatedAt,
  };
}

export async function saveTestSandboxToServer(
  payload: unknown,
): Promise<{ updatedAt: string }> {
  const res = await fetch('/api/test-sandbox', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload }),
  });
  const data = (await res.json()) as { error?: string; updatedAt?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to save Test Mode threads to disk.');
  }
  return { updatedAt: data.updatedAt ?? new Date().toISOString() };
}

export async function deleteTestSandboxOnServer(): Promise<void> {
  const res = await fetch('/api/test-sandbox', { method: 'DELETE' });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to clear Test Mode file from disk.');
  }
}

export class SensitiveUnlockError extends Error {
  needsTotpSetup?: boolean;
  constructor(message: string, needsTotpSetup?: boolean) {
    super(message);
    this.needsTotpSetup = needsTotpSetup;
  }
}

export async function deleteVaultOnServer(token: string, code: string): Promise<void> {
  const res = await fetch('/api/vault', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ code, clientNowMs: Date.now() }),
  });
  const data = (await res.json()) as {
    error?: string;
    deleted?: boolean;
    needsTotpSetup?: boolean;
  };
  if (!res.ok || !data.deleted) {
    throw new SensitiveUnlockError(
      data.error || 'Could not delete profile and encrypted vault.',
      data.needsTotpSetup,
    );
  }
}

export async function verifyTotpOnServer(token: string, code: string): Promise<void> {
  const res = await fetch('/api/vault/verify-totp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ code, clientNowMs: Date.now() }),
  });
  const data = (await res.json()) as {
    error?: string;
    verified?: boolean;
    needsTotpSetup?: boolean;
  };
  if (!res.ok || !data.verified) {
    throw new SensitiveUnlockError(
      data.error || 'Invalid 6-digit Authenticator code.',
      data.needsTotpSetup,
    );
  }
}

export async function fetchTotpStatus(
  token: string,
): Promise<{ enabled: boolean; enrolledAt: string | null }> {
  const res = await fetch('/api/vault/totp/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    error?: string;
    enabled?: boolean;
    enrolledAt?: string | null;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Could not check Authenticator status.');
  }
  return {
    enabled: Boolean(data.enabled),
    enrolledAt: data.enrolledAt ?? null,
  };
}

export async function beginTotpSetupOnServer(
  token: string,
  currentCode?: string,
): Promise<{ otpauthUri: string; manualSecret: string; qrDataUrl: string; serverUtc: string }> {
  const res = await fetch('/api/vault/totp/begin-setup', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...(currentCode ? { currentCode } : {}),
      clientNowMs: Date.now(),
    }),
  });
  const data = (await res.json()) as {
    error?: string;
    otpauthUri?: string;
    manualSecret?: string;
    qrDataUrl?: string;
    serverUtc?: string;
  };
  if (!res.ok || !data.otpauthUri || !data.manualSecret || !data.qrDataUrl) {
    throw new Error(data.error || 'Failed to generate Authenticator QR code.');
  }
  return {
    otpauthUri: data.otpauthUri,
    manualSecret: data.manualSecret,
    qrDataUrl: data.qrDataUrl,
    serverUtc: data.serverUtc ?? new Date().toISOString(),
  };
}

export async function confirmTotpSetupOnServer(
  token: string,
  code: string,
): Promise<{ enabled: boolean; enrolledAt: string }> {
  const res = await fetch('/api/vault/totp/confirm-setup', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ code, clientNowMs: Date.now() }),
  });
  const data = (await res.json()) as {
    error?: string;
    enabled?: boolean;
    enrolledAt?: string;
  };
  if (!res.ok || !data.enabled) {
    throw new Error(data.error || 'Could not verify Authenticator code.');
  }
  return {
    enabled: true,
    enrolledAt: data.enrolledAt ?? new Date().toISOString(),
  };
}

export async function unlockSensitiveModeOnServer(
  token: string,
  code: string,
): Promise<void> {
  const res = await fetch('/api/vault/sensitive-unlock', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ code, clientNowMs: Date.now() }),
  });
  const data = (await res.json()) as {
    error?: string;
    unlocked?: boolean;
    needsTotpSetup?: boolean;
  };
  if (!res.ok || !data.unlocked) {
    throw new SensitiveUnlockError(
      data.error || 'Could not verify 6-digit Authenticator code.',
      data.needsTotpSetup,
    );
  }
}

export async function fetchPendingInferenceBlob(
  token: string,
): Promise<WrappedPendingQueueBlob | null> {
  const res = await fetch('/api/vault/pending-inference', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    exists?: boolean;
    pendingBlob?: WrappedPendingQueueBlob | null;
  };
  return data.exists && data.pendingBlob ? data.pendingBlob : null;
}

export async function savePendingInferenceBlob(
  token: string,
  pendingBlob: WrappedPendingQueueBlob,
  keepalive = false,
): Promise<void> {
  await fetch('/api/vault/pending-inference', {
    method: 'PUT',
    keepalive,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ pendingBlob }),
  });
}

export async function clearPendingInferenceBlob(token: string): Promise<void> {
  await fetch('/api/vault/pending-inference', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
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
    console.error('[Gateway testOutboundAdapter] FAILED', {
      provider: params.provider,
      model: params.config.model,
      status: res.status,
      data,
    });
    throw new Error(data.error || `Failed to test ${params.provider} adapter.`);
  }
  if (!data.ok) {
    console.error('[Gateway testOutboundAdapter] Adapter returned NOT OK', {
      provider: params.provider,
      model: data.model ?? params.config.model,
      status: res.status,
      message: data.message ?? data.error,
      targetRoute: data.targetRoute,
    });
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
    totpCode?: string;
    exactPrompt: string;
    mitmApproved?: boolean;
    directSend?: boolean;
    providerConfig: OutboundProviderEndpointConfig;
    apiKey?: string;
  },
  signal?: AbortSignal,
): Promise<{
  provider: OutboundProviderId;
  adapter: string;
  model: string;
  text: string;
  groundingLinks: GroundingLink[];
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  tokensEstimated: boolean;
}> {
  const res = await fetch('/api/gateway/escalate', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      provider: params.provider,
      code: params.totpCode,
      clientNowMs: Date.now(),
      exactPrompt: params.exactPrompt,
      mitmApproved: params.mitmApproved,
      directSend: params.directSend,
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
    model?: string;
    text?: string;
    groundingLinks?: GroundingLink[];
    latencyMs?: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    tokensEstimated?: boolean;
    needsTotpSetup?: boolean;
  };
  if (!res.ok) {
    console.error('[Gateway escalateToSuperiorThought] FAILED', {
      provider: params.provider,
      model: params.providerConfig.model,
      useSearchGrounding: params.providerConfig.useSearchGrounding,
      status: res.status,
      error: data.error,
      promptChars: params.exactPrompt.length,
    });
    throw new SensitiveUnlockError(
      data.error || 'Outbound gateway escalation failed.',
      data.needsTotpSetup,
    );
  }
  return {
    provider: data.provider ?? params.provider,
    adapter: data.adapter ?? params.provider,
    model: data.model ?? params.providerConfig.model ?? '',
    text: data.text ?? '',
    groundingLinks: Array.isArray(data.groundingLinks) ? data.groundingLinks : [],
    latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
    inputTokens: typeof data.inputTokens === 'number' ? data.inputTokens : 0,
    outputTokens: typeof data.outputTokens === 'number' ? data.outputTokens : 0,
    totalTokens: typeof data.totalTokens === 'number' ? data.totalTokens : 0,
    tokensEstimated: Boolean(data.tokensEstimated),
  };
}

export async function reanchorTripStayBackground(
  token: string,
  params: {
    provider: OutboundProviderId;
    providerConfig: OutboundProviderEndpointConfig;
    apiKey?: string;
    destination: string;
    tripWindow?: string;
    stay: {
      name: string;
      area?: string;
      tierLabel?: string;
      price?: string;
      perks?: string[];
      commuteNote?: string;
    };
    plansText: string;
  },
  signal?: AbortSignal,
): Promise<{
  provider: OutboundProviderId;
  adapter: string;
  model: string;
  literalPrompt: string;
  text: string;
  groundingLinks: GroundingLink[];
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  tokensEstimated: boolean;
}> {
  const res = await fetch('/api/gateway/reanchor-trip-stay', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      provider: params.provider,
      providerConfig: {
        endpointUrl: params.providerConfig.endpointUrl,
        model: params.providerConfig.model,
        useSearchGrounding: params.providerConfig.useSearchGrounding,
      },
      apiKey: params.apiKey?.trim() || undefined,
      destination: params.destination,
      tripWindow: params.tripWindow,
      stay: params.stay,
      plansText: params.plansText,
    }),
  });
  const data = (await res.json()) as {
    error?: string;
    provider?: OutboundProviderId;
    adapter?: string;
    model?: string;
    literalPrompt?: string;
    text?: string;
    groundingLinks?: GroundingLink[];
    latencyMs?: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    tokensEstimated?: boolean;
  };
  if (!res.ok) {
    console.error('[Gateway reanchorTripStayBackground] FAILED', {
      provider: params.provider,
      model: params.providerConfig.model,
      status: res.status,
      error: data.error,
    });
    throw new Error(data.error || 'Could not rebuild itinerary for the selected stay.');
  }
  return {
    provider: data.provider ?? params.provider,
    adapter: data.adapter ?? params.provider,
    model: data.model ?? params.providerConfig.model ?? '',
    literalPrompt: data.literalPrompt ?? '',
    text: data.text ?? '',
    groundingLinks: Array.isArray(data.groundingLinks) ? data.groundingLinks : [],
    latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
    inputTokens: typeof data.inputTokens === 'number' ? data.inputTokens : 0,
    outputTokens: typeof data.outputTokens === 'number' ? data.outputTokens : 0,
    totalTokens: typeof data.totalTokens === 'number' ? data.totalTokens : 0,
    tokensEstimated: Boolean(data.tokensEstimated),
  };
}

export interface ThreadArchiveFileEntry {
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  modifiedAt: string;
}

export async function fetchDefaultThreadArchiveFolder(): Promise<{
  defaultFolderPath: string;
  files: ThreadArchiveFileEntry[];
}> {
  const res = await fetch('/api/threads-archive/default-folder', {
    cache: 'no-store',
  });
  const data = (await res.json()) as {
    error?: string;
    defaultFolderPath?: string;
    files?: ThreadArchiveFileEntry[];
  };
  if (!res.ok || !data.defaultFolderPath) {
    throw new Error(data.error || 'Could not resolve default export folder.');
  }
  return {
    defaultFolderPath: data.defaultFolderPath,
    files: Array.isArray(data.files) ? data.files : [],
  };
}

export async function listThreadArchiveFiles(folderPath?: string): Promise<{
  folderPath: string;
  files: ThreadArchiveFileEntry[];
}> {
  const res = await fetch('/api/threads-archive/list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath: folderPath?.trim() || undefined }),
  });
  const data = (await res.json()) as {
    error?: string;
    folderPath?: string;
    files?: ThreadArchiveFileEntry[];
  };
  if (!res.ok || !data.folderPath) {
    throw new Error(data.error || 'Could not read export folder.');
  }
  return {
    folderPath: data.folderPath,
    files: Array.isArray(data.files) ? data.files : [],
  };
}

export async function exportThreadsArchiveToServerFolder(params: {
  folderPath?: string;
  sourceLabel?: string;
  challenges: unknown[];
}): Promise<{
  folderPath: string;
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  threadCount: number;
  exportedAt: string;
  zipBase64: string;
  files: ThreadArchiveFileEntry[];
}> {
  const res = await fetch('/api/threads-archive/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      folderPath: params.folderPath?.trim() || undefined,
      sourceLabel: params.sourceLabel,
      challenges: params.challenges,
    }),
  });
  const data = (await res.json()) as {
    error?: string;
    folderPath?: string;
    fileName?: string;
    fullPath?: string;
    sizeBytes?: number;
    threadCount?: number;
    exportedAt?: string;
    zipBase64?: string;
    files?: ThreadArchiveFileEntry[];
  };
  if (!res.ok || !data.fullPath || !data.zipBase64 || !data.fileName) {
    throw new Error(data.error || 'Failed to export threads ZIP to folder.');
  }
  return {
    folderPath: data.folderPath || '',
    fileName: data.fileName,
    fullPath: data.fullPath,
    sizeBytes: data.sizeBytes ?? 0,
    threadCount: data.threadCount ?? params.challenges.length,
    exportedAt: data.exportedAt ?? new Date().toISOString(),
    zipBase64: data.zipBase64,
    files: Array.isArray(data.files) ? data.files : [],
  };
}

export async function loadThreadArchiveFromServerFolder(params: {
  folderPath?: string;
  fileName?: string;
}): Promise<{
  folderPath: string;
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  zipBase64: string;
}> {
  const res = await fetch('/api/threads-archive/import-from-folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      folderPath: params.folderPath?.trim() || undefined,
      fileName: params.fileName?.trim() || undefined,
    }),
  });
  const data = (await res.json()) as {
    error?: string;
    folderPath?: string;
    fileName?: string;
    fullPath?: string;
    sizeBytes?: number;
    zipBase64?: string;
  };
  if (!res.ok || !data.zipBase64 || !data.fileName || !data.fullPath) {
    throw new Error(data.error || 'Failed to load ZIP backup from folder.');
  }
  return {
    folderPath: data.folderPath || '',
    fileName: data.fileName,
    fullPath: data.fullPath,
    sizeBytes: data.sizeBytes ?? 0,
    zipBase64: data.zipBase64,
  };
}

