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
  sendOtp: (phone) => apiRequest('/auth/send-otp', { method: 'POST', body: { phone }, skipAuth: true }),
  verifyOtp: (phone, otp) =>
    apiRequest('/auth/verify-otp', { method: 'POST', body: { phone, otp }, skipAuth: true }),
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
  split: (id, memberUserIds) =>
    apiRequest(`/groups/${id}/split`, { method: 'POST', body: { memberUserIds } }),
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

