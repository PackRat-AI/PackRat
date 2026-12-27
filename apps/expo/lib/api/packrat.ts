import { createApiClient } from '@packrat/api-client';
import { SessionExpiredError, verifySession } from 'expo-app/features/auth/lib/session';
import { sessionExpired } from 'expo-app/features/auth/store';
import { getApiBaseUrl } from 'expo-app/lib/api/getBaseUrl';
import { authClient, parseSessionToken } from 'expo-app/lib/auth-client';
import * as SecureStore from 'expo-app/lib/secureStore';
import { Platform } from 'react-native';

const COOKIE_STORE_KEY = 'packrat_cookie';

// On web expoClient short-circuits and expo-secure-store is an empty stub, so
// we fall back to authClient.getSession(). Cache the token for 30s to keep
// apiClient's per-request token lookup from tripping Better Auth's prod
// rate limit. Invalidated by onNeedsReauth.
const WEB_TOKEN_CACHE_MS = 30_000;
let cachedToken: string | null = null;
let cachedTokenExpiresAt = 0;
let pendingTokenRequest: Promise<string | null> | null = null;

/** The signed-in session token, for requests the API client cannot make itself (WebSockets). */
export async function getSessionToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    const now = Date.now();
    if (cachedToken && now < cachedTokenExpiresAt) return cachedToken;
    pendingTokenRequest ??= authClient
      .getSession()
      .then(({ data }) => {
        cachedToken = data?.session?.token ?? null;
        cachedTokenExpiresAt = Date.now() + WEB_TOKEN_CACHE_MS;
        return cachedToken;
      })
      .finally(() => {
        pendingTokenRequest = null;
      });
    return pendingTokenRequest;
  }
  const cookieStr = await SecureStore.getItemAsync(COOKIE_STORE_KEY);
  return parseSessionToken(cookieStr);
}

export const apiClient = createApiClient({
  baseUrl: getApiBaseUrl(),
  auth: {
    // While the sign-in has lapsed, fail before the request leaves the device: sync keeps its
    // pending changes and retries locally, and nothing hammers the API with doomed requests.
    getAccessToken: () => {
      if (sessionExpired.peek()) throw new SessionExpiredError();
      // On web, auth lives in the HttpOnly session cookie; returning null lets
      // @packrat/api-client send credentials: 'include' instead of an unsigned Bearer token.
      if (Platform.OS === 'web') return null;
      return getSessionToken();
    },
    // Better Auth has no separate refresh-token endpoint; the 60-day sliding session
    // token is the only credential. Returning null here is intentional.
    getRefreshToken: () => null,
    onAccessTokenRefreshed: () => {},
    onNeedsReauth: async () => {
      cachedToken = null;
      cachedTokenExpiresAt = 0;
      pendingTokenRequest = null;
      // A 401 alone proves nothing; re-check, try a silent sign-in, and only then pause sync.
      await verifySession();
    },
  },
});

export type PackRatApi = typeof apiClient;
