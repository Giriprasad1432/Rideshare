import { apiRequest } from './client';

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const authApi = {
  createGuestSession: () => apiRequest('/auth/guest', { method: 'POST', skipAuth: true }),
  login: (payload) =>
    apiRequest('/auth/login', { method: 'POST', body: payload, skipAuth: true }),
  sendOtp: (payload) =>
    apiRequest('/auth/send-otp', {
      method: 'POST',
      body: typeof payload === 'string' ? { phone: payload, channel: 'phone' } : payload,
      skipAuth: true,
    }),
  verifyOtp: (payload, legacyOtp) =>
    apiRequest('/auth/verify-otp', {
      method: 'POST',
      body:
        typeof payload === 'string'
          ? { phone: payload, otp: legacyOtp, channel: 'phone' }
          : payload,
      skipAuth: true,
    }),
  sendPasswordResetOtp: (email) =>
    apiRequest('/auth/password/send-otp', { method: 'POST', body: { email }, skipAuth: true }),
  resetPassword: (payload) =>
    apiRequest('/auth/password/reset', { method: 'POST', body: payload, skipAuth: true }),
  sendLinkEmailOtp: (email) =>
    apiRequest('/auth/email/send-otp', { method: 'POST', body: { email } }),
  verifyLinkEmailOtp: (email, otp) =>
    apiRequest('/auth/email/verify-otp', { method: 'POST', body: { email, otp } }),
  logout: (refreshToken) => apiRequest('/auth/logout', { method: 'POST', body: { refreshToken } }),
  getMe: () => apiRequest('/auth/me'),
  updateProfile: (payload) => apiRequest('/auth/profile', { method: 'PATCH', body: payload }),
};

export const requestApi = {
  create: (payload) => apiRequest('/requests', { method: 'POST', body: payload }),
  getActive: () => apiRequest('/requests/active'),
  getHistory: (limit = 10) => apiRequest(`/requests/history${buildQuery({ limit })}`),
  update: (id, payload) => apiRequest(`/requests/${id}`, { method: 'PATCH', body: payload }),
  cancel: (id) => apiRequest(`/requests/${id}/cancel`, { method: 'POST' }),
};

export const groupApi = {
  getAvailable: (params) =>
    apiRequest(`/groups/available${buildQuery(params)}`, { allowGuest: true }),
  create: (payload) => apiRequest('/groups', { method: 'POST', body: payload }),
  getMy: () => apiRequest('/groups/my'),
  getById: (id) => apiRequest(`/groups/${id}`),
  leave: (id, reopenRequest = false) =>
    apiRequest(`/groups/${id}/leave`, { method: 'POST', body: { reopenRequest } }),
  closeMatching: (id) => apiRequest(`/groups/${id}/close-matching`, { method: 'PATCH' }),
  reopenMatching: (id) => apiRequest(`/groups/${id}/reopen-matching`, { method: 'PATCH' }),
  keepAlive: (id) => apiRequest(`/groups/${id}/keep-alive`, { method: 'POST' }),
  checkIn: (id, coordinates) =>
    apiRequest(`/groups/${id}/checkin`, { method: 'POST', body: { coordinates } }),
  split: (id, memberUserIds) =>
    apiRequest(`/groups/${id}/split`, { method: 'POST', body: { memberUserIds } }),
};

export const messageApi = {
  list: (groupId, params = {}) =>
    apiRequest(`/groups/${groupId}/messages${buildQuery(params)}`),
  send: (groupId, text) =>
    apiRequest(`/groups/${groupId}/messages`, { method: 'POST', body: { text } }),
};

export const journeyApi = {
  start: (payload) => apiRequest('/journeys/start', { method: 'POST', body: payload }),
  getByGroup: (groupId) => apiRequest(`/journeys/group/${groupId}`),
  getById: (id) => apiRequest(`/journeys/${id}`),
  updateLocation: (id, payload) =>
    apiRequest(`/journeys/${id}/location`, { method: 'PATCH', body: payload }),
  stopLocation: (id) => apiRequest(`/journeys/${id}/location`, { method: 'DELETE' }),
  sendSos: (id, payload = {}) =>
    apiRequest(`/journeys/${id}/sos`, { method: 'POST', body: payload }),
  createShare: (id) => apiRequest(`/journeys/${id}/share`, { method: 'POST' }),
  revokeShare: (id) => apiRequest(`/journeys/${id}/share`, { method: 'DELETE' }),
  getShared: (token) =>
    apiRequest(`/journeys/shared/${encodeURIComponent(token)}`, { skipAuth: true }),
  confirmActive: (id) => apiRequest(`/journeys/${id}/confirm-active`, { method: 'POST' }),
  complete: (id) => apiRequest(`/journeys/${id}/complete`, { method: 'POST' }),
  cancel: (id) => apiRequest(`/journeys/${id}/cancel`, { method: 'POST' }),
};

export const matchingApi = {
  getSuggestions: (params) => apiRequest(`/matching/suggestions${buildQuery(params)}`),
  getGroupSuggestions: (groupId, params) =>
    apiRequest(`/matching/groups/${groupId}/suggestions${buildQuery(params)}`),
};

export const connectionApi = {
  create: (payload) => apiRequest('/connections', { method: 'POST', body: payload }),
  list: (status = 'PENDING') => apiRequest(`/connections${buildQuery({ status })}`),
  accept: (id) => apiRequest(`/connections/${id}/accept`, { method: 'POST' }),
  decline: (id) => apiRequest(`/connections/${id}/decline`, { method: 'POST' }),
  cancel: (id) => apiRequest(`/connections/${id}/cancel`, { method: 'POST' }),
};

