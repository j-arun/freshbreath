import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveOutboundAdapter } from './server/outboundAdapters';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 8001;
const VAULT_DIR = path.resolve(__dirname, 'data', 'vaults');
fs.mkdirSync(VAULT_DIR, { recursive: true });

interface StoredVaultRecord {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  passphrase1Salt: string;
  passphrase1Hash: string;
  passphrase2Salt: string;
  passphrase2Hash: string;
  vaultBlob: unknown;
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
  app.use(express.json({ limit: '2mb' }));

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

      fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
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

  // Verify passphrase before revealing stored profile text in Settings
  app.post('/api/vault/verify-passphrase', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const { passphrase } = req.body ?? {};
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (typeof passphrase !== 'string' || !passphrase.trim()) {
        res.status(400).json({ error: 'Please enter your passphrase.' });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }

      const raw = fs.readFileSync(filePath, 'utf8');
      const record = JSON.parse(raw) as StoredVaultRecord;

      const trimmedPassphrase = passphrase.trim();
      const matches1 = verifySecret(trimmedPassphrase, record.passphrase1Salt, record.passphrase1Hash);
      const matches2 = verifySecret(trimmedPassphrase, record.passphrase2Salt, record.passphrase2Hash);

      if (!matches1 && !matches2) {
        res.status(401).json({ error: 'Invalid passphrase.' });
        return;
      }

      res.json({ verified: true });
    } catch {
      res.status(500).json({ error: 'Failed to verify passphrase.' });
    }
  });

  // Permanently delete the user's profile and encrypted vault file after verifying passphrase
  app.delete('/api/vault', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const { passphrase } = req.body ?? {};
      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (typeof passphrase !== 'string' || !passphrase.trim()) {
        res.status(400).json({ error: 'Please enter your passphrase to confirm permanent deletion.' });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }

      const raw = fs.readFileSync(filePath, 'utf8');
      const record = JSON.parse(raw) as StoredVaultRecord;

      const trimmedPassphrase = passphrase.trim();
      const matches1 = verifySecret(trimmedPassphrase, record.passphrase1Salt, record.passphrase1Hash);
      const matches2 = verifySecret(trimmedPassphrase, record.passphrase2Salt, record.passphrase2Hash);

      if (!matches1 && !matches2) {
        res.status(401).json({ error: 'Invalid passphrase. Your profile and vault were not deleted.' });
        return;
      }

      fs.unlinkSync(filePath);
      if (req.authToken) {
        sessions.delete(req.authToken);
      }

      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete encrypted vault.' });
    }
  });

  // Adapter Diagnostics Endpoint — tests Gemini (@google/genai), Anthropic Claude (/v1/messages), or Fable (OpenAI-compatible)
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
      res.status(400).json({ ok: false, message });
    }
  });

  // Tier 2 Outbound Escalation Gateway (Gemini, Anthropic Claude, or Fable)
  // Requires Man-in-the-Middle prompt approval AND vault passphrase key verification.
  // Strict literal pass-through: sends ONLY exactPrompt with zero hidden profile additions.
  app.post('/api/gateway/escalate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const username = req.authUsername;
      const {
        provider,
        passphrase,
        exactPrompt,
        mitmApproved,
        providerConfig,
        publicLlamaConfig,
        fableConfig,
        apiKey,
      } = req.body ?? {};

      if (!username) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (mitmApproved !== true) {
        res.status(400).json({
          error: 'Man-in-the-Middle prompt review approval is required before escalating.',
        });
        return;
      }
      if (typeof passphrase !== 'string' || !passphrase.trim()) {
        res.status(401).json({
          error: 'Your vault passphrase key must be entered to authorize any outbound escalation. No data was sent.',
        });
        return;
      }

      const filePath = resolveVaultFile(username);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Encrypted vault file not found.' });
        return;
      }

      const rawVault = fs.readFileSync(filePath, 'utf8');
      const record = JSON.parse(rawVault) as StoredVaultRecord;
      const trimmedPassphrase = passphrase.trim();
      const matches1 = verifySecret(trimmedPassphrase, record.passphrase1Salt, record.passphrase1Hash);
      const matches2 = verifySecret(trimmedPassphrase, record.passphrase2Salt, record.passphrase2Hash);
      if (!matches1 && !matches2) {
        res.status(401).json({
          error: 'Invalid vault passphrase key. Escalation was blocked and no data was sent.',
        });
        return;
      }

      const adapter = resolveOutboundAdapter(provider);

      if (typeof exactPrompt !== 'string' || exactPrompt.trim().length < 8) {
        res.status(400).json({ error: 'A reviewed outbound prompt is required before escalation.' });
        return;
      }
      if (exactPrompt.length > 12000) {
        res.status(400).json({ error: 'Outbound prompt exceeds 12,000 character safety limit.' });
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
    console.log(`Fresh Breath server listening on port ${PORT}`);
  });
}

startServer();
