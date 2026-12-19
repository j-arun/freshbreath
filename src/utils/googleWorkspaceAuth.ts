import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const;

export interface GoogleUserSummary {
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  uid?: string;
}

export interface GoogleWorkspaceSession {
  user: GoogleUserSummary;
  accessToken: string;
  authSource: 'firebase-popup' | 'gis-token-client';
}

export class GoogleUnauthorizedDomainError extends Error {
  hostname: string;
  origin: string;
  projectId: string;
  oAuthClientId: string;
  canRetryDirectGis: boolean;

  constructor(params: {
    message: string;
    hostname: string;
    origin: string;
    projectId: string;
    oAuthClientId: string;
    canRetryDirectGis: boolean;
  }) {
    super(params.message);
    this.name = 'GoogleUnauthorizedDomainError';
    this.hostname = params.hostname;
    this.origin = params.origin;
    this.projectId = params.projectId;
    this.oAuthClientId = params.oAuthClientId;
    this.canRetryDirectGis = params.canRetryDirectGis;
  }
}

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GisTokenResponse) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => GisTokenClient;
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_WORKSPACE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account',
});

let isSigningIn = false;
// Keep Google Workspace access token strictly in JS memory (never localStorage or sessionStorage).
let cachedAccessToken: string | null = null;
let cachedUserSummary: GoogleUserSummary | null = null;

function toUserSummary(user: User): GoogleUserSummary {
  return {
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    uid: user.uid,
  };
}

async function fetchGoogleUserInfo(accessToken: string): Promise<GoogleUserSummary> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      return { email: null, displayName: null, photoURL: null };
    }
    const info = (await res.json()) as {
      email?: string;
      name?: string;
      picture?: string;
      sub?: string;
    };
    return {
      email: info.email ?? null,
      displayName: info.name ?? null,
      photoURL: info.picture ?? null,
      uid: info.sub,
    };
  } catch {
    return { email: null, displayName: null, photoURL: null };
  }
}

let gisLoadPromise: Promise<{ ok: boolean; reason?: string }> | null = null;

async function loadGisScriptIfNeeded(): Promise<{ ok: boolean; reason?: string }> {
  if (window.google?.accounts?.oauth2?.initTokenClient) {
    return { ok: true };
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<{ ok: boolean; reason?: string }>((resolve) => {
    // Remove any stale/failed script tag before injecting a fresh one
    const staleScripts = document.querySelectorAll<HTMLScriptElement>(
      'script[src^="https://accounts.google.com/gsi/client"]',
    );
    staleScripts.forEach((node) => node.remove());

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;

    let settled = false;
    const finish = (result: { ok: boolean; reason?: string }) => {
      if (settled) return;
      settled = true;
      window.clearInterval(pollInterval);
      window.clearTimeout(timeout);
      if (!result.ok) {
        gisLoadPromise = null;
      }
      resolve(result);
    };

    const pollInterval = window.setInterval(() => {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        finish({ ok: true });
      }
    }, 100);

    const timeout = window.setTimeout(() => {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        finish({ ok: true });
      } else {
        finish({
          ok: false,
          reason:
            navigator.onLine === false
              ? 'Your browser appears to be offline.'
              : 'Timed out waiting for https://accounts.google.com/gsi/client (check firewall, DNS, or browser tracker/ad blockers).',
        });
      }
    }, 8000);

    script.onload = () => {
      // Give GIS a moment to attach window.google.accounts.oauth2
      window.setTimeout(() => {
        if (window.google?.accounts?.oauth2?.initTokenClient) {
          finish({ ok: true });
        } else {
          finish({
            ok: false,
            reason:
              'https://accounts.google.com/gsi/client loaded but did not initialize OAuth2.',
          });
        }
      }, 150);
    };

    script.onerror = () => {
      finish({
        ok: false,
        reason:
          'Your browser or network blocked https://accounts.google.com/gsi/client (check ad-blocker, Brave Shields, tracking protection, or corporate proxy).',
      });
    };

    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export function getDefaultGoogleOAuthClientId(): string {
  return firebaseConfig.oAuthClientId ?? '';
}

export function normalizeGoogleClientId(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/[\s"'`]+/g, '').trim();
}

export async function signInWithGoogleDirectGis(
  customClientId?: string,
): Promise<GoogleWorkspaceSession> {
  const cleanedCustom = normalizeGoogleClientId(customClientId);
  if (cleanedCustom && !cleanedCustom.endsWith('.apps.googleusercontent.com')) {
    throw new Error(
      'Invalid OAuth Client ID format. Paste the Web Client ID ending in ".apps.googleusercontent.com" from Google Auth Platform → Clients.',
    );
  }
  const clientId = cleanedCustom || firebaseConfig.oAuthClientId;
  if (!clientId) {
    throw new Error(
      'Google OAuth Client ID is missing. Enter your Web OAuth Client ID in Settings → Google Sync.',
    );
  }

  // Only await script loading if it is not already warm on window (preserves synchronous click popup activation)
  if (!window.google?.accounts?.oauth2?.initTokenClient) {
    const loadResult = await loadGisScriptIfNeeded();
    if (!loadResult.ok || !window.google?.accounts?.oauth2?.initTokenClient) {
      throw new Error(
        `Could not load Google Identity Services. ${loadResult.reason ?? 'Check internet connectivity or browser tracker/ad blockers.'}`,
      );
    }
  }

  const oauth2 = window.google.accounts.oauth2;
  isSigningIn = true;
  try {
    const tokenResponse = await new Promise<GisTokenResponse>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_WORKSPACE_SCOPES.join(' '),
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                resp.error_description ||
                  resp.error ||
                  'Google did not return an access token.',
              ),
            );
            return;
          }
          resolve(resp);
        },
        error_callback: (err) => {
          const reason = err.type || '';
          if (reason === 'popup_closed') {
            reject(
              new Error(
                `Google sign-in popup closed. If Google showed "Error 400: origin_mismatch", open Client ID "${clientId}" in Google Cloud Console → Authorized JavaScript origins and add "${window.location.origin}" (no trailing slash).`,
              ),
            );
            return;
          }
          reject(
            new Error(
              err.message ||
                err.type ||
                'Google sign-in popup was blocked. Allow pop-ups for this site and try again.',
            ),
          );
        },
      });
      client.requestAccessToken({ prompt: 'consent select_account' });
    });

    const accessToken = tokenResponse.access_token!;
    const userSummary = await fetchGoogleUserInfo(accessToken);
    cachedAccessToken = accessToken;
    cachedUserSummary = userSummary;
    return {
      user: userSummary,
      accessToken,
      authSource: 'gis-token-client',
    };
  } finally {
    isSigningIn = false;
  }
}

export function initGoogleWorkspaceAuth(
  onAuthSuccess: (user: GoogleUserSummary, accessToken: string) => void,
  onAuthNeedsSignIn: (rememberedUser: GoogleUserSummary | null) => void,
): () => void {
  // Warm up GIS script silently in background in case Firebase domain allowlist fallback is needed
  void loadGisScriptIfNeeded();

  return onAuthStateChanged(auth, (user: User | null) => {
    if (cachedAccessToken) {
      const summary = user ? toUserSummary(user) : cachedUserSummary;
      if (summary) {
        onAuthSuccess(summary, cachedAccessToken);
        return;
      }
    }
    if (!isSigningIn) {
      cachedAccessToken = null;
      cachedUserSummary = null;
      onAuthNeedsSignIn(user ? toUserSummary(user) : null);
    }
  });
}

export async function signInWithGoogleWorkspace(
  customClientId?: string,
): Promise<GoogleWorkspaceSession> {
  const trimmedCustom = normalizeGoogleClientId(customClientId);
  if (trimmedCustom) {
    return signInWithGoogleDirectGis(trimmedCustom);
  }

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google access permission. Please try signing in again.');
    }
    const summary = toUserSummary(result.user);
    cachedAccessToken = credential.accessToken;
    cachedUserSummary = summary;
    return {
      user: summary,
      accessToken: cachedAccessToken,
      authSource: 'firebase-popup',
    };
  } catch (err: unknown) {
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    const errMessage = err instanceof Error ? err.message : String(err);

    if (
      errCode === 'auth/unauthorized-domain' ||
      errMessage.includes('auth/unauthorized-domain')
    ) {
      let gisFallbackErrorMessage = '';
      // If GIS script is already warm in window, try direct GIS token client immediately
      if (window.google?.accounts?.oauth2?.initTokenClient && firebaseConfig.oAuthClientId) {
        try {
          isSigningIn = false;
          return await signInWithGoogleDirectGis();
        } catch (gisErr) {
          gisFallbackErrorMessage =
            gisErr instanceof Error ? ` ${gisErr.message}` : '';
        }
      }

      throw new GoogleUnauthorizedDomainError({
        message: `Firebase Auth blocked "${window.location.hostname}" (auth/unauthorized-domain). Add this domain in Firebase Console → Authentication → Settings → Authorized domains, or add "${window.location.origin}" under Authorized JavaScript origins for Client ID "${firebaseConfig.oAuthClientId ?? ''}".${gisFallbackErrorMessage}`,
        hostname: window.location.hostname,
        origin: window.location.origin,
        projectId: firebaseConfig.projectId,
        oAuthClientId: firebaseConfig.oAuthClientId ?? '',
        canRetryDirectGis: Boolean(firebaseConfig.oAuthClientId),
      });
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export function getCachedGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearCachedGoogleAccessToken(): void {
  cachedAccessToken = null;
  cachedUserSummary = null;
}

export async function signOutGoogleWorkspace(): Promise<void> {
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  cachedUserSummary = null;
  if (tokenToRevoke && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(tokenToRevoke);
    } catch {
      // Ignore revoke failure
    }
  }
  await auth.signOut();
}
