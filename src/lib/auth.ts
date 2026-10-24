import * as storage from './storage';

export class AuthError extends Error {
  constructor(message = 'Not signed in to Google') {
    super(message);
    this.name = 'AuthError';
  }
}

function getAuthToken(interactive: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (result) => {
      const err = chrome.runtime.lastError;
      // Chrome passes either a string (older) or { token } (newer) to the callback.
      const token = typeof result === 'string' ? result : (result as { token?: string } | undefined)?.token;
      if (err || !token) reject(new AuthError(err?.message || 'No token returned'));
      else resolve(token);
    });
  });
}

function removeCachedToken(token: string): Promise<void> {
  return new Promise((resolve) => chrome.identity.removeCachedAuthToken({ token }, () => resolve()));
}

/**
 * Returns an OAuth token. Interactive mode shows Google's consent screen and
 * must be called from a visible extension page (onboarding/options), not the
 * popup, which closes as soon as the consent window takes focus.
 */
export async function getToken(interactive = false): Promise<string> {
  const token = await getAuthToken(interactive);
  await storage.set('authStatus', 'signed_in');
  return token;
}

/** Interactive sign-in; turns Chrome's raw errors into readable messages. */
export async function signIn(): Promise<void> {
  try {
    await getToken(true);
  } catch (e) {
    const msg = (e as Error).message || '';
    if (/client id|oauth2/i.test(msg) && /invalid|bad/i.test(msg)) {
      throw new AuthError('The OAuth client ID is not set up. Add WXT_GOOGLE_CLIENT_ID to .env and rebuild (see README).');
    }
    if (/did not approve|canceled|cancelled/i.test(msg)) throw new AuthError('Sign-in was cancelled.');
    throw new AuthError(msg || 'Sign-in failed.');
  }
}

/** Revokes the token at Google, clears Chrome's cache and local account data. */
export async function signOut(): Promise<void> {
  try {
    const token = await getAuthToken(false);
    await removeCachedToken(token);
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
  } catch {
    // Already signed out.
  }
  await new Promise<void>((r) => chrome.identity.clearAllCachedAuthTokens(() => r()));
  await storage.clearAccountData();
  await storage.set('authStatus', 'signed_out');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch() with a Google token.
 * - 401: drop the cached token, get a fresh one, retry once; then AuthError.
 * - 429 / 5xx: exponential backoff (honours Retry-After), up to 5 attempts.
 */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let token: string;
  try {
    token = await getToken(false);
  } catch {
    await storage.set('authStatus', 'needs_signin');
    throw new AuthError();
  }
  let retried401 = false;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 && !retried401) {
      retried401 = true;
      await removeCachedToken(token);
      try {
        token = await getToken(false);
      } catch {
        await storage.set('authStatus', 'needs_signin');
        throw new AuthError('Google access expired or was revoked. Please sign in again.');
      }
      continue;
    }
    if (res.status === 401) {
      await storage.set('authStatus', 'needs_signin');
      throw new AuthError('Google access expired or was revoked. Please sign in again.');
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      const retryAfter = Number(res.headers.get('Retry-After'));
      const wait = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt + Math.random() * 250;
      console.warn(`[pulsebar] ${res.status} from ${url}, retrying in ${Math.round(wait)}ms`);
      await sleep(wait);
      continue;
    }
    return res;
  }
}
