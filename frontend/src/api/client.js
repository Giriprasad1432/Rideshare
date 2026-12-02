const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');

const STORAGE_KEYS = {
  accessToken: 'rideshare_access_token',
  refreshToken: 'rideshare_refresh_token',
  guestToken: 'rideshare_guest_token',
};

export class ApiError extends Error {
  constructor(status, message, code = 'API_ERROR', details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isJwtExpired(token, skewSeconds = 15) {
  if (!token || typeof token !== 'string') return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 <= Date.now() + skewSeconds * 1000;
  } catch {
    return true;
  }
}

export const tokenStore = {
  getAccessToken: () => localStorage.getItem(STORAGE_KEYS.accessToken),
  getRefreshToken: () => localStorage.getItem(STORAGE_KEYS.refreshToken),
  getGuestToken: () => localStorage.getItem(STORAGE_KEYS.guestToken),
  setUserTokens(accessToken, refreshToken) {
    localStorage.setItem(STORAGE_KEYS.accessToken, accessToken);
    if (refreshToken) {
      localStorage.setItem(STORAGE_KEYS.refreshToken, refreshToken);
    }
    localStorage.removeItem(STORAGE_KEYS.guestToken);
  },
  setGuestToken(guestToken) {
    localStorage.setItem(STORAGE_KEYS.guestToken, guestToken);
  },
  clearUserTokens() {
    localStorage.removeItem(STORAGE_KEYS.accessToken);
    localStorage.removeItem(STORAGE_KEYS.refreshToken);
  },
  clearAll() {
    localStorage.removeItem(STORAGE_KEYS.accessToken);
    localStorage.removeItem(STORAGE_KEYS.refreshToken);
    localStorage.removeItem(STORAGE_KEYS.guestToken);
  },
};

let onAuthInvalidated = null;
export function setAuthInvalidatedHandler(fn) {
  onAuthInvalidated = fn;
}

let refreshPromise = null;
let guestPromise = null;

async function rawFetch(path, options = {}) {
  const { method = 'GET', body, headers = {}, token } = options;
  const finalHeaders = {
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const errObj = payload?.error || {};
    throw new ApiError(
      response.status,
      errObj.message || response.statusText || 'Request failed',
      errObj.code || 'REQUEST_FAILED',
      errObj.details
    );
  }

  return payload?.data ?? payload;
}

async function rotateAccessToken() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = tokenStore.getRefreshToken();
      if (!refreshToken) {
        throw new ApiError(401, 'Session expired', 'NO_REFRESH_TOKEN');
      }
      const data = await rawFetch('/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
      });
      tokenStore.setUserTokens(data.accessToken, data.refreshToken);
      return data.accessToken;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function refreshGuestToken() {
  if (!guestPromise) {
    guestPromise = (async () => {
      const data = await rawFetch('/auth/guest', { method: 'POST' });
      tokenStore.setGuestToken(data.guestToken);
      return data.guestToken;
    })().finally(() => {
      guestPromise = null;
    });
  }
  return guestPromise;
}

function invalidateUserSession() {
  tokenStore.clearUserTokens();
  if (typeof onAuthInvalidated === 'function') {
    onAuthInvalidated();
  }
}

async function prepareAuthToken({ skipAuth, allowGuest }) {
  if (skipAuth) return null;

  let accessToken = tokenStore.getAccessToken();
  if (accessToken && isJwtExpired(accessToken)) {
    if (tokenStore.getRefreshToken()) {
      try {
        accessToken = await rotateAccessToken();
      } catch {
        invalidateUserSession();
        accessToken = null;
      }
    } else {
      invalidateUserSession();
      accessToken = null;
    }
  }

  if (accessToken) {
    return accessToken;
  }

  let guestToken = tokenStore.getGuestToken();
  if (allowGuest && (!guestToken || isJwtExpired(guestToken))) {
    guestToken = await refreshGuestToken();
  }

  return guestToken;
}

export async function apiRequest(path, options = {}) {
  const { skipAuth = false, allowGuest = false, _retried = false, ...rest } = options;

  const tokenToUse = await prepareAuthToken({ skipAuth, allowGuest });

  try {
    return await rawFetch(path, { ...rest, token: tokenToUse });
  } catch (error) {
    if (error.status !== 401 || skipAuth || _retried) {
      throw error;
    }

    const hadAccessToken = Boolean(tokenStore.getAccessToken());
    if (hadAccessToken && tokenStore.getRefreshToken()) {
      try {
        await rotateAccessToken();
        return apiRequest(path, { ...options, _retried: true });
      } catch (refreshError) {
        invalidateUserSession();
        if (!allowGuest) {
          throw refreshError;
        }
      }
    } else if (hadAccessToken) {
      invalidateUserSession();
      if (!allowGuest) {
        throw error;
      }
    }

    if (allowGuest || tokenStore.getGuestToken()) {
      await refreshGuestToken();
      return apiRequest(path, { ...options, _retried: true });
    }

    throw error;
  }
}

async function ensureValidAccessToken() {
  let accessToken = tokenStore.getAccessToken();
  if (!accessToken) return null;
  if (isJwtExpired(accessToken)) {
    if (!tokenStore.getRefreshToken()) {
      invalidateUserSession();
      return null;
    }
    try {
      accessToken = await rotateAccessToken();
    } catch {
      invalidateUserSession();
      return null;
    }
  }
  return accessToken;
}

export { API_BASE_URL, ensureValidAccessToken, refreshGuestToken };
