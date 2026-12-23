import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import JSZip from 'jszip';
import { resolveOutboundAdapter } from './server/outboundAdapters';
import {
  buildOtpAuthUri,
  buildTotpMismatchMessage,
  generateTotpSecret,
  verifyTotpCode,
} from './server/totp';
import {
  buildZeroPiiStayAnchorPrompt,
  extractPlanSectionsOnly,
} from './src/utils/tripsPlanPatch';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 8001;
const DATA_DIR = path.resolve(__dirname, 'data');
const VAULT_DIR = path.resolve(DATA_DIR, 'vaults');
const TEST_SANDBOX_FILE = path.resolve(DATA_DIR, 'test-sandbox.json');
const USER_HOME_DIR =
  os.homedir() || process.env.USERPROFILE || process.env.HOME || __dirname;
const DEFAULT_THREAD_EXPORTS_DIR = path.resolve(
  USER_HOME_DIR,
  'freshbreath',
  'data',
  'thread-exports',
);
fs.mkdirSync(VAULT_DIR, { recursive: true });
fs.mkdirSync(DEFAULT_THREAD_EXPORTS_DIR, { recursive: true });

function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

interface StoredTotpState {
  enabled: boolean;
  secret?: string;
  pendingSecret?: string;
  enrolledAt?: string;
}

interface StoredVaultRecord {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  passphrase1Salt: string;
  passphrase1Hash: string;
  passphrase2Salt: string;
  passphrase2Hash: string;
  vaultBlob: unknown;
  totp?: StoredTotpState;
  createdAt: string;
  updatedAt: string;
}

interface SessionEntry {
  username: string;
  expiresAt: number;
}

const sessions = new Map<string, SessionEntry>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours

function sanitizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,32}$/.test(trimmed)) return null;
  return trimmed;
}

function resolveVaultFile(username: string): string {
  const resolved = path.resolve(VAULT_DIR, `${username}.fbvault.json`);
  if (!resolved.startsWith(VAULT_DIR + path.sep)) {
    throw new Error('Invalid vault path');
  }
  return resolved;
}

function resolvePendingFile(username: string): string {
  const resolved = path.resolve(VAULT_DIR, `${username}.pending.enc.json`);
  if (!resolved.startsWith(VAULT_DIR + path.sep)) {
    throw new Error('Invalid pending queue path');
  }
  return resolved;
}

function hashSecret(secret: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifySecret(secret: string, salt: string, expectedHashHex: string): boolean {
  const derived = crypto.scryptSync(secret, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function createSession(username: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    username,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

interface AuthenticatedRequest extends Request {
  authUsername?: string;
  authToken?: string;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please log in with your passphrase.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const entry = sessions.get(token);
  if (!entry || entry.expiresAt < Date.now()) {
    sessions.delete(token);
    res.status(401).json({ error: 'Session expired. Please log in again with your passphrase.' });
    return;
  }
  entry.expiresAt = Date.now() + SESSION_TTL_MS;
  req.authUsername = entry.username;
  req.authToken = token;
  next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Local disk persistence for Test Mode sandbox threads (data/test-sandbox.json)
  app.get('/api/test-sandbox', (_req: Request, res: Response) => {
    try {
      if (!fs.existsSync(TEST_SANDBOX_FILE)) {
        res.json({ exists: false, payload: null });
        return;
      }
      const raw = fs.readFileSync(TEST_SANDBOX_FILE, 'utf8');
      const parsed = JSON.parse(raw) as { payload?: unknown; updatedAt?: string } | null;
      const payload =
        parsed && typeof parsed === 'object' && 'payload' in parsed ? parsed.payload : parsed;
      res.json({
        exists: Boolean(payload && typeof payload === 'object'),
        payload: payload ?? null,
        updatedAt:
          parsed && typeof parsed === 'object' && typeof parsed.updatedAt === 'string'
            ? parsed.updatedAt
            : undefined,
      });
    } catch {
      res.status(500).json({ error: 'Failed to read Test Mode data from disk.' });
    }
  });

  app.put('/api/test-sandbox', (req: Request, res: Response) => {
    try {
      const { payload } = req.body ?? {};
      if (
        !payload ||
        typeof payload !== 'object' ||
        !Array.isArray((payload as { challenges?: unknown }).challenges)
      ) {
        res.status(400).json({ error: 'Valid Test Mode payload with challenges array is required.' });
        return;
      }
      const updatedAt = new Date().toISOString();
      writeJsonAtomic(TEST_SANDBOX_FILE, {
        payload,
        updatedAt,
      });
      res.json({ ok: true, updatedAt });
    } catch {
      res.status(500).json({ error: 'Failed to save Test Mode threads to disk.' });
    }
  });

  app.delete('/api/test-sandbox', (_req: Request, res: Response) => {
    try {
      if (fs.existsSync(TEST_SANDBOX_FILE)) {
        fs.unlinkSync(TEST_SANDBOX_FILE);
      }
      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to clear Test Mode file from disk.' });
    }
  });

  // Check whether any vault exists or a specific username exists
  app.get('/api/vault/status', (req: Request, res: Response) => {
    try {
      const files = fs.readdirSync(VAULT_DIR).filter((f) => f.endsWith('.fbvault.json'));
      const requestedUser = sanitizeUsername(req.query.username);
      const userExists = requestedUser ? files.includes(`${requestedUser}.fbvault.json`) : false;
      const usernames = files.map((f) => f.replace(/\.fbvault\.json$/, ''));
      res.json({
        hasAnyVault: files.length > 0,
        userExists,
        usernames,
      });
    } catch {
      res.status(500).json({ error: 'Failed to inspect encrypted vault directory.' });
    }
  });

  // Create initial user vault with username, password, 2 generated passphrase verifiers, and encrypted blob
  app.post('/api/vault/create', (req: Request, res: Response) => {
    try {
      const { username: rawUsername, password, passphrase1, passphrase2, vaultBlob } = req.body ?? {};
      const username = sanitizeUsername(rawUsername);
      if (!username) {
        res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, _, or -).' });
        return;
      }
      if (typeof password !== 'string' || password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      if (
        typeof passphrase1 !== 'string' ||
        passphrase1.trim().length < 16 ||
        typeof passphrase2 !== 'string' ||
        passphrase2.trim().length < 16
      ) {
        res.status(400).json({ error: 'Two valid generated passphrases are required.' });
        return;
      }
      if (!vaultBlob || typeof vaultBlob !== 'object') {
        res.status(400).json({ error: 'Encrypted vault payload is required.' });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (fs.existsSync(filePath)) {
        res.status(409).json({ error: 'A vault for this username already exists. Please log in with your passphrase.' });
        return;
      }

      const pwd = hashSecret(password);
      const p1 = hashSecret(passphrase1.trim());
      const p2 = hashSecret(passphrase2.trim());
      const now = new Date().toISOString();

      const record: StoredVaultRecord = {
        username,
        passwordSalt: pwd.salt,
        passwordHash: pwd.hash,
        passphrase1Salt: p1.salt,
        passphrase1Hash: p1.hash,
        passphrase2Salt: p2.salt,
        passphrase2Hash: p2.hash,
        vaultBlob,
        createdAt: now,
        updatedAt: now,
      };

      fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
      const token = createSession(username);

      res.status(201).json({
        token,
        username,
        vaultFileName: `${username}.fbvault.json`,
      });
    } catch {
      res.status(500).json({ error: 'Unable to create encrypted vault file.' });
    }
  });

  // Log in strictly using Username + Passphrase (1 or 2)
  app.post('/api/vault/login', (req: Request, res: Response) => {
    try {
      const { username: rawUsername, passphrase } = req.body ?? {};
      const username = sanitizeUsername(rawUsername);
      if (!username || typeof passphrase !== 'string' || !passphrase.trim()) {
        res.status(400).json({ error: 'Username and passphrase are required.' });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(401).json({ error: 'Invalid username or passphrase.' });
        return;
      }

      const raw = fs.readFileSync(filePath, 'utf8');
      const record = JSON.parse(raw) as StoredVaultRecord;

      const trimmedPassphrase = passphrase.trim();
      const matches1 = verifySecret(trimmedPassphrase, record.passphrase1Salt, record.passphrase1Hash);
      const matches2 = verifySecret(trimmedPassphrase, record.passphrase2Salt, record.passphrase2Hash);

      if (!matches1 && !matches2) {
        res.status(401).json({ error: 'Invalid username or passphrase.' });
        return;
      }

      const token = createSession(username);
      res.json({
        token,
        username,
        slotUsed: matches1 ? 1 : 2,
        totpEnabled: Boolean(record.totp?.enabled),
        vaultBlob: record.vaultBlob,
        updatedAt: record.updatedAt,
      });
    } catch {
      res.status(500).json({ error: 'Failed to verify credentials against encrypted vault.' });
    }
  });

  // Persist updated client-encrypted vault blob to filesystem
  app.put('/api/vault', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const { vaultBlob } = req.body ?? {};
      if (!username || !vaultBlob || typeof vaultBlob !== 'object') {
        res.status(400).json({ error: 'Valid encrypted vault payload required.' });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }

      const raw = fs.readFileSync(filePath, 'utf8');
      const record = JSON.parse(raw) as StoredVaultRecord;
      record.vaultBlob = vaultBlob;
      record.updatedAt = new Date().toISOString();

      writeJsonAtomic(filePath, record);
      res.json({ ok: true, updatedAt: record.updatedAt });
    } catch {
      res.status(500).json({ error: 'Failed to save encrypted vault file.' });
    }
  });

  app.post('/api/vault/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.authToken) {
      sessions.delete(req.authToken);
    }
    res.json({ ok: true });
  });

  // Verify 6-digit Authenticator (TOTP) code before in-app transactions (view profile, edit profile, unlock thread)
  // Authenticator OTP protection disabled: verify immediately for authenticated session
  app.post('/api/vault/verify-totp', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ verified: true });
  });

  // Permanently delete the user's profile and encrypted vault file (no Authenticator OTP required)
  app.delete('/api/vault', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }

      fs.unlinkSync(filePath);
      const pendingPath = resolvePendingFile(username);
      if (fs.existsSync(pendingPath)) {
        fs.unlinkSync(pendingPath);
      }
      if (req.authToken) {
        sessions.delete(req.authToken);
      }

      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete encrypted vault.' });
    }
  });

  // Check whether an Authenticator (TOTP) app is bound to this vault
  app.get('/api/vault/totp/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }
      const record = JSON.parse(fs.readFileSync(filePath, 'utf8')) as StoredVaultRecord;
      res.json({
        enabled: Boolean(record.totp?.enabled && record.totp?.secret),
        enrolledAt: record.totp?.enrolledAt ?? null,
      });
    } catch {
      res.status(500).json({ error: 'Failed to read Authenticator status.' });
    }
  });

  // Begin Authenticator (TOTP) enrollment (session-authenticated; rotating an existing TOTP requires current 6-digit OTP)
  app.post('/api/vault/totp/begin-setup', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const { currentCode, clientNowMs } = req.body ?? {};
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }
      const record = JSON.parse(fs.readFileSync(filePath, 'utf8')) as StoredVaultRecord;

      if (record.totp?.enabled && record.totp?.secret) {
        if (typeof currentCode !== 'string' || !currentCode.trim()) {
          res.status(400).json({ error: 'Enter your current 6-digit Authenticator code to rotate.' });
          return;
        }
        if (!verifyTotpCode(record.totp.secret, currentCode)) {
          res.status(401).json({ error: buildTotpMismatchMessage(clientNowMs) });
          return;
        }
      }

      const pendingSecret = generateTotpSecret();
      const otpauthUri = buildOtpAuthUri(username, pendingSecret);
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });

      record.totp = {
        enabled: Boolean(record.totp?.enabled && record.totp?.secret),
        secret: record.totp?.secret,
        enrolledAt: record.totp?.enrolledAt,
        pendingSecret,
      };
      record.updatedAt = new Date().toISOString();
      fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');

      res.json({
        otpauthUri,
        manualSecret: pendingSecret,
        qrDataUrl,
        serverUtc: new Date().toISOString(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to initialize Authenticator setup.' });
    }
  });

  // Confirm Authenticator (TOTP) enrollment by verifying the first 6-digit code
  app.post('/api/vault/totp/confirm-setup', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const { code, clientNowMs } = req.body ?? {};
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (typeof code !== 'string' || !code.trim()) {
        res.status(400).json({ error: '6-digit Authenticator code is required.' });
        return;
      }
      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }
      const record = JSON.parse(fs.readFileSync(filePath, 'utf8')) as StoredVaultRecord;

      const pendingSecret = record.totp?.pendingSecret;
      if (!pendingSecret) {
        res.status(400).json({ error: 'No Authenticator setup in progress. Generate a QR code first.' });
        return;
      }
      if (!verifyTotpCode(pendingSecret, code)) {
        res.status(401).json({ error: buildTotpMismatchMessage(clientNowMs) });
        return;
      }

      const now = new Date().toISOString();
      record.totp = {
        enabled: true,
        secret: pendingSecret,
        enrolledAt: now,
      };
      record.updatedAt = now;
      fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');

      res.json({ enabled: true, enrolledAt: now });
    } catch {
      res.status(500).json({ error: 'Failed to confirm Authenticator binding.' });
    }
  });

  // Authenticator OTP protection disabled: unlock immediately for authenticated session
  app.post('/api/vault/sensitive-unlock', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ unlocked: true, verifiedAt: new Date().toISOString() });
  });

  // Encrypted pending-inference queue file endpoints (stores AES-GCM ciphertext only, never plaintext)
  app.get('/api/vault/pending-inference', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const pendingPath = resolvePendingFile(username);
      if (!fs.existsSync(pendingPath)) {
        res.json({ exists: false, pendingBlob: null });
        return;
      }
      const pendingBlob = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as unknown;
      res.json({ exists: true, pendingBlob });
    } catch {
      res.status(500).json({ error: 'Failed to read encrypted pending queue.' });
    }
  });

  app.put('/api/vault/pending-inference', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const { pendingBlob } = req.body ?? {};
      const blobObj =
        pendingBlob && typeof pendingBlob === 'object'
          ? (pendingBlob as Record<string, unknown>)
          : null;
      if (
        !username ||
        !blobObj ||
        blobObj.format !== 'fresh-breath-pending-v1' ||
        blobObj.cipher !== 'AES-GCM-256' ||
        typeof blobObj.ivB64 !== 'string' ||
        typeof blobObj.ciphertextB64 !== 'string'
      ) {
        res.status(400).json({ error: 'Valid AES-GCM encrypted pending queue payload required.' });
        return;
      }
      const pendingPath = resolvePendingFile(username);
      fs.writeFileSync(pendingPath, JSON.stringify(pendingBlob, null, 2), 'utf8');
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to save encrypted pending queue.' });
    }
  });

  app.delete('/api/vault/pending-inference', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const pendingPath = resolvePendingFile(username);
      if (fs.existsSync(pendingPath)) {
        fs.unlinkSync(pendingPath);
      }
      res.json({ cleared: true });
    } catch {
      res.status(500).json({ error: 'Failed to clear encrypted pending queue.' });
    }
  });

  // Adapter Diagnostics Endpoint — tests Google's Gemini or Anthropic's Claude (Fable) via direct/proxy adapters
  app.post('/api/gateway/test-adapter', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { provider, config, apiKey } = req.body ?? {};
      const adapter = resolveOutboundAdapter(provider);
      const cfg = typeof config === 'object' && config !== null ? config : {};

      const result = await adapter.testConnection({
        endpointUrl: typeof cfg.endpointUrl === 'string' ? cfg.endpointUrl : undefined,
        model: typeof cfg.model === 'string' ? cfg.model : undefined,
        useSearchGrounding:
          typeof cfg.useSearchGrounding === 'boolean' ? cfg.useSearchGrounding : true,
        apiKey:
          adapter.providerId === 'gemini'
            ? undefined
            : typeof apiKey === 'string'
              ? apiKey
              : undefined,
      });

      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Outbound adapter test failed.';
      console.error(`[API /api/gateway/test-adapter] ERROR:`, err);
      res.status(400).json({ ok: false, message });
    }
  });

  // Tier 2 Outbound Escalation Gateway (Google's Gemini or Anthropic's Claude)
  // Dev Mode uses authenticated directSend (no MITM/OTP popup); Test Mode or explicit MITM sends verify approval & OTP.
  // Strict literal pass-through: sends ONLY exactPrompt with zero hidden profile additions.
  app.post('/api/gateway/escalate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const {
        provider,
        code,
        clientNowMs,
        exactPrompt,
        mitmApproved,
        directSend,
        providerConfig,
        publicLlamaConfig,
        fableConfig,
        apiKey,
      } = req.body ?? {};

      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }

      const isDirectSend = directSend === true;
      if (!isDirectSend && mitmApproved !== true) {
        res.status(400).json({
          error: 'Prompt review confirmation is required before escalating.',
        });
        return;
      }

      const adapter = resolveOutboundAdapter(provider);

      if (typeof exactPrompt !== 'string' || exactPrompt.trim().length < 8) {
        res.status(400).json({ error: 'A reviewed outbound prompt is required before escalation.' });
        return;
      }
      if (exactPrompt.length > 60000) {
        res.status(400).json({ error: 'Outbound prompt exceeds 60,000 character safety limit.' });
        return;
      }

      const rawCfg = providerConfig ?? publicLlamaConfig ?? fableConfig ?? {};
      const cfg = typeof rawCfg === 'object' && rawCfg !== null ? rawCfg : {};
      const resolvedSessionKey =
        adapter.providerId === 'gemini'
          ? undefined
          : typeof apiKey === 'string' && apiKey.trim()
            ? apiKey.trim()
            : typeof cfg.apiKey === 'string' && cfg.apiKey.trim()
              ? cfg.apiKey.trim()
              : undefined;

      const result = await adapter.sendPrompt(
        {
          endpointUrl: typeof cfg.endpointUrl === 'string' ? cfg.endpointUrl : undefined,
          model: typeof cfg.model === 'string' ? cfg.model : undefined,
          useSearchGrounding:
            typeof cfg.useSearchGrounding === 'boolean' ? cfg.useSearchGrounding : true,
          apiKey: resolvedSessionKey,
        },
        exactPrompt,
      );

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Outbound gateway request failed.';
      console.error(`[API /api/gateway/escalate] ERROR:`, err);
      const status =
        message.includes('not configured') ||
        message.includes('Invalid') ||
        message.includes('required') ||
        message.includes('valid public') ||
        message.includes('Unsupported')
          ? 400
          : 500;
      res.status(status).json({ error: message });
    }
  });

  // Zero-PII Stay-Anchor Itinerary Re-optimization (runs in background without MITM/OTP popup).
  // Strictly constructs the prompt server-side from trip destination, selected hotel metadata,
  // and === PLAN: === blocks ONLY — zero personal profile data is accepted or transmitted.
  // Returns literalPrompt alongside the response so the frontend records every call in the Escalations Audit Log.
  app.post('/api/gateway/reanchor-trip-stay', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const {
        provider,
        providerConfig,
        apiKey,
        destination,
        tripWindow,
        stay,
        plansText,
      } = req.body ?? {};

      const cleanText = (val: unknown, maxLen: number): string =>
        typeof val === 'string' ? val.trim().replace(/\r\n/g, '\n').slice(0, maxLen) : '';

      const stayObj = stay && typeof stay === 'object' ? (stay as Record<string, unknown>) : {};
      const stayName = cleanText(stayObj.name, 140);
      if (!stayName) {
        res.status(400).json({ error: 'A selected stay name is required to optimize the itinerary.' });
        return;
      }

      const safePlansOnly = extractPlanSectionsOnly(cleanText(plansText, 9000));
      if (!safePlansOnly) {
        res.status(400).json({ error: 'No structured === PLAN: === itinerary blocks were found to re-anchor.' });
        return;
      }

      const stayPerks = Array.isArray(stayObj.perks)
        ? stayObj.perks
            .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            .map((p) => p.trim().slice(0, 60))
            .slice(0, 6)
        : [];

      const literalPrompt = buildZeroPiiStayAnchorPrompt({
        destination: cleanText(destination, 120),
        tripWindow: cleanText(tripWindow, 80) || undefined,
        stayName,
        stayArea: cleanText(stayObj.area, 160) || undefined,
        stayTierLabel: cleanText(stayObj.tierLabel, 40) || undefined,
        stayPrice: cleanText(stayObj.price, 80) || undefined,
        stayPerks,
        stayCommuteNote: cleanText(stayObj.commuteNote, 180) || undefined,
        plansOnlyText: safePlansOnly,
      });

      const adapter = resolveOutboundAdapter(provider || 'gemini');
      const rawCfg = providerConfig && typeof providerConfig === 'object' ? (providerConfig as Record<string, unknown>) : {};
      const resolvedSessionKey =
        adapter.providerId === 'gemini'
          ? undefined
          : typeof apiKey === 'string' && apiKey.trim()
            ? apiKey.trim()
            : undefined;

      const result = await adapter.sendPrompt(
        {
          endpointUrl: typeof rawCfg.endpointUrl === 'string' ? rawCfg.endpointUrl : undefined,
          model: typeof rawCfg.model === 'string' ? rawCfg.model : undefined,
          useSearchGrounding:
            typeof rawCfg.useSearchGrounding === 'boolean' ? rawCfg.useSearchGrounding : true,
          apiKey: resolvedSessionKey,
        },
        literalPrompt,
      );

      res.json({
        ...result,
        literalPrompt,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Background itinerary re-optimization failed.';
      console.error(`[API /api/gateway/reanchor-trip-stay] ERROR:`, err);
      const status =
        message.includes('not configured') ||
        message.includes('Invalid') ||
        message.includes('required') ||
        message.includes('valid public') ||
        message.includes('Unsupported')
          ? 400
          : 500;
      res.status(status).json({ error: message });
    }
  });

  const ALLOWED_BG_EXT_MIME: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
  };

  function resolveLocalFreshBreathFolder(): { dir: string; folderName: string } | null {
    const homeDirs = Array.from(
      new Set([os.homedir(), process.env.USERPROFILE || '', process.env.HOME || ''].filter(Boolean)),
    );
    const folderCandidates = ['Fresh Breath', 'Fresh Breathe'];
    for (const home of homeDirs) {
      const picturesDir = path.join(home, 'Pictures');
      for (const candidate of folderCandidates) {
        const dir = path.join(picturesDir, candidate);
        try {
          if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
            return { dir: fs.realpathSync(dir), folderName: `Pictures/${candidate}` };
          }
        } catch {
          // Ignore unreadable paths
        }
      }
    }
    return null;
  }

  function listLocalBackgroundImages(): {
    folderFound: boolean;
    folderName: string | null;
    images: Array<{ filename: string; label: string; url: string }>;
  } {
    const found = resolveLocalFreshBreathFolder();
    if (!found) {
      return { folderFound: false, folderName: null, images: [] };
    }
    try {
      const entries = fs.readdirSync(found.dir, { withFileTypes: true });
      const images = entries
        .filter((entry) => {
          if (!entry.isFile()) return false;
          const ext = path.extname(entry.name).toLowerCase();
          return Boolean(ALLOWED_BG_EXT_MIME[ext]);
        })
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 12)
        .map((entry) => ({
          filename: entry.name,
          label: entry.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || entry.name,
          url: `/api/local-backgrounds/file/${encodeURIComponent(entry.name)}`,
        }));
      return {
        folderFound: true,
        folderName: found.folderName,
        images,
      };
    } catch {
      return { folderFound: false, folderName: null, images: [] };
    }
  }

  app.get('/api/local-backgrounds', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(listLocalBackgroundImages());
  });

  app.get('/api/local-backgrounds/file/:filename', (req: Request, res: Response) => {
    const found = resolveLocalFreshBreathFolder();
    if (!found) {
      res.status(404).json({ error: 'Local Fresh Breath Pictures folder not found.' });
      return;
    }
    const rawName = String(req.params.filename || '');
    const safeName = path.basename(rawName);
    if (!safeName || safeName !== rawName || safeName.includes('\0')) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const ext = path.extname(safeName).toLowerCase();
    const mimeType = ALLOWED_BG_EXT_MIME[ext];
    if (!mimeType) {
      res.status(400).json({ error: 'Unsupported image type.' });
      return;
    }
    const targetPath = path.join(found.dir, safeName);
    try {
      const realTarget = fs.realpathSync(targetPath);
      if (
        !realTarget.startsWith(found.dir + path.sep) ||
        !fs.statSync(realTarget).isFile()
      ) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      res.setHeader('Content-Type', mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.sendFile(realTarget);
    } catch {
      res.status(404).json({ error: 'Image not found.' });
    }
  });

  // Versioned filesystem prompt templates registry (read-only, strictly path-confined to /prompts)
  const PROMPTS_DIR = path.resolve(__dirname, 'prompts');
  const PROMPT_ID_PATTERN = /^[a-z0-9_-]{2,40}$/;
  const PROMPT_VERSION_PATTERN = /^v\d{1,4}$/;

  interface PromptVersionEntry {
    version: string;
    name: string;
    createdAt: string;
    changelog: string;
    file: string;
  }

  interface PromptSectionEntry {
    id: string;
    label: string;
    category: string;
    defaultVersion: string;
    latestVersion: string;
    versions: PromptVersionEntry[];
  }

  interface PromptManifest {
    schemaVersion: number;
    updatedAt: string;
    sections: PromptSectionEntry[];
  }

  function loadPromptManifest(): PromptManifest | null {
    try {
      const manifestPath = path.resolve(PROMPTS_DIR, 'manifest.json');
      if (!manifestPath.startsWith(PROMPTS_DIR + path.sep)) return null;
      if (!fs.existsSync(manifestPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as PromptManifest;
      if (!Array.isArray(parsed.sections)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  app.get('/api/prompts', (_req: Request, res: Response) => {
    const manifest = loadPromptManifest();
    if (!manifest) {
      res.status(404).json({ error: 'Prompt template manifest not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(manifest);
  });

  app.get('/api/prompts/:sectionId/:version', (req: Request, res: Response) => {
    const sectionId = String(req.params.sectionId || '').trim().toLowerCase();
    const version = String(req.params.version || '').trim().toLowerCase();

    if (!PROMPT_ID_PATTERN.test(sectionId) || !PROMPT_VERSION_PATTERN.test(version)) {
      res.status(400).json({ error: 'Invalid prompt section or version identifier.' });
      return;
    }

    const manifest = loadPromptManifest();
    if (!manifest) {
      res.status(404).json({ error: 'Prompt template manifest not found.' });
      return;
    }

    const section = manifest.sections.find((s) => s.id === sectionId);
    const meta = section?.versions.find((v) => v.version.toLowerCase() === version);
    if (!section || !meta) {
      res.status(404).json({ error: 'Prompt template version not found.' });
      return;
    }

    const targetPath = path.resolve(PROMPTS_DIR, meta.file);
    try {
      const realPromptsRoot = fs.realpathSync(PROMPTS_DIR);
      const realTarget = fs.realpathSync(targetPath);
      if (
        !realTarget.startsWith(realPromptsRoot + path.sep) ||
        !fs.statSync(realTarget).isFile()
      ) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      const content = fs.readFileSync(realTarget, 'utf8');
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        sectionId: section.id,
        sectionLabel: section.label,
        version: meta.version,
        isLatest: section.latestVersion === meta.version,
        defaultVersion: section.defaultVersion,
        latestVersion: section.latestVersion,
        meta,
        content,
      });
    } catch {
      res.status(404).json({ error: 'Prompt template file missing on disk.' });
    }
  });

  // Portable unlocked Threads ZIP Export & Import (works identically in Test Mode and Dev Mode)
  function resolveThreadArchiveDir(requestedPath?: unknown): string {
    const raw = typeof requestedPath === 'string' ? requestedPath.trim() : '';
    if (!raw) {
      fs.mkdirSync(DEFAULT_THREAD_EXPORTS_DIR, { recursive: true });
      return fs.realpathSync(DEFAULT_THREAD_EXPORTS_DIR);
    }
    if (raw.includes('\0') || /[\r\n]/.test(raw)) {
      throw new Error('Invalid folder path.');
    }
    const expanded =
      raw === '~'
        ? os.homedir()
        : raw.startsWith('~/') || raw.startsWith('~\\')
          ? path.join(os.homedir(), raw.slice(2))
          : raw;
    const resolved = path.resolve(expanded);
    fs.mkdirSync(resolved, { recursive: true });
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      throw new Error('The specified path is not a folder.');
    }
    return fs.realpathSync(resolved);
  }

  function listZipFilesInDir(dirPath: string): Array<{
    fileName: string;
    fullPath: string;
    sizeBytes: number;
    modifiedAt: string;
  }> {
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      return entries
        .filter((e) => e.isFile() && /\.zip$/i.test(e.name))
        .map((e) => {
          const fullPath = path.join(dirPath, e.name);
          const st = fs.statSync(fullPath);
          return {
            fileName: e.name,
            fullPath,
            sizeBytes: st.size,
            modifiedAt: st.mtime.toISOString(),
          };
        })
        .sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt))
        .slice(0, 25);
    } catch {
      return [];
    }
  }

  function makeThreadArchiveFileName(now = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
      now.getHours(),
    )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    return `threads-backup-${stamp}.zip`;
  }

  function slugifyArchivePart(input: string): string {
    const cleaned = input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return cleaned || 'thread';
  }

  app.get('/api/threads-archive/default-folder', (_req: Request, res: Response) => {
    try {
      const defaultFolderPath = resolveThreadArchiveDir();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        defaultFolderPath,
        files: listZipFilesInDir(defaultFolderPath),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not access default export folder.',
      });
    }
  });

  app.post('/api/threads-archive/list', (req: Request, res: Response) => {
    try {
      const folderPath = resolveThreadArchiveDir(req.body?.folderPath);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        folderPath,
        files: listZipFilesInDir(folderPath),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not read export folder.',
      });
    }
  });

  app.post('/api/threads-archive/export', async (req: Request, res: Response) => {
    try {
      const { folderPath: requestedFolder, sourceLabel, challenges } = req.body ?? {};
      if (!Array.isArray(challenges)) {
        res.status(400).json({ error: 'Threads list is required for export.' });
        return;
      }

      const targetDir = resolveThreadArchiveDir(requestedFolder);
      const exportedAt = new Date().toISOString();
      const fileName = makeThreadArchiveFileName();
      const fullPath = path.join(targetDir, fileName);

      const manifest = {
        format: 'fresh-breath-threads-archive',
        version: 1,
        locked: false,
        exportedAt,
        sourceLabel: typeof sourceLabel === 'string' && sourceLabel.trim() ? sourceLabel.trim() : 'workspace',
        threadCount: challenges.length,
      };

      const zip = new JSZip();
      zip.file('manifest.json', JSON.stringify(manifest, null, 2));
      zip.file('threads.json', JSON.stringify(challenges, null, 2));

      const threadsFolder = zip.folder('threads');
      if (threadsFolder) {
        challenges.forEach((ch: Record<string, unknown>, idx: number) => {
          const prefix = String(idx + 1).padStart(3, '0');
          const title = typeof ch?.title === 'string' ? ch.title : 'thread';
          threadsFolder.file(
            `${prefix}-${slugifyArchivePart(title)}.json`,
            JSON.stringify(ch, null, 2),
          );
        });
      }

      zip.file(
        'README.txt',
        [
          'Portable Unlocked Threads Archive',
          `Exported: ${exportedAt}`,
          `Source: ${manifest.sourceLabel}`,
          `Threads: ${challenges.length}`,
          '',
          'This ZIP is unlocked (no passphrase or user lock).',
          'Import it inside Settings -> Thread Backup (Export & Import ZIP)',
          'in Test Mode, any logged-in user, or on another desktop.',
        ].join('\n'),
      );

      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      const tmpPath = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, zipBuffer);
      fs.renameSync(tmpPath, fullPath);

      res.json({
        ok: true,
        folderPath: targetDir,
        fileName,
        fullPath,
        sizeBytes: zipBuffer.length,
        threadCount: challenges.length,
        exportedAt,
        zipBase64: zipBuffer.toString('base64'),
        files: listZipFilesInDir(targetDir),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to export threads ZIP to folder.',
      });
    }
  });

  app.post('/api/threads-archive/import-from-folder', (req: Request, res: Response) => {
    try {
      const targetDir = resolveThreadArchiveDir(req.body?.folderPath);
      const requestedName =
        typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';

      let chosenName = requestedName;
      if (!chosenName) {
        const files = listZipFilesInDir(targetDir);
        if (files.length === 0) {
          res.status(404).json({ error: `No .zip thread backups found in ${targetDir}.` });
          return;
        }
        chosenName = files[0].fileName;
      }

      const safeName = path.basename(chosenName);
      if (
        !safeName ||
        safeName !== chosenName ||
        safeName.includes('\0') ||
        !/\.zip$/i.test(safeName)
      ) {
        res.status(400).json({ error: 'Invalid ZIP filename.' });
        return;
      }

      const candidatePath = path.resolve(targetDir, safeName);
      if (!fs.existsSync(candidatePath)) {
        res.status(404).json({ error: `ZIP file not found: ${safeName}` });
        return;
      }
      const realTarget = fs.realpathSync(candidatePath);
      if (
        !realTarget.startsWith(targetDir + path.sep) ||
        !fs.statSync(realTarget).isFile()
      ) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const zipBuffer = fs.readFileSync(realTarget);
      res.json({
        ok: true,
        folderPath: targetDir,
        fileName: safeName,
        fullPath: realTarget,
        sizeBytes: zipBuffer.length,
        zipBase64: zipBuffer.toString('base64'),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to load ZIP backup from folder.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const geminiLen = process.env.GEMINI_API_KEY?.trim().length ?? 0;
    const claudeLen = process.env.ANTHROPIC_API_KEY?.trim().length ?? 0;
    console.log(`Fresh Breath server listening on port ${PORT}`);
    console.log(
      `[Startup] GEMINI_API_KEY: ${geminiLen > 0 ? `SET (len=${geminiLen})` : 'NOT SET'} | ANTHROPIC_API_KEY: ${claudeLen > 0 ? `SET (len=${claudeLen})` : 'NOT SET'}`,
    );
  });
}

startServer();
