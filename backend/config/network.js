function parseCorsOrigins(raw = process.env.CORS_ORIGIN) {
  const list = String(raw || '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return list.length > 0 ? list : ['http://localhost:5173'];
}

function createCorsOriginChecker(allowedOrigins = parseCorsOrigins()) {
  const allowAll = allowedOrigins.includes('*');
  const allowedSet = new Set(allowedOrigins);

  return (origin, callback) => {
    // Allow non-browser / same-origin health checks without an Origin header
    if (!origin || allowAll) {
      return callback(null, true);
    }

    const normalized = String(origin).trim().replace(/\/+$/, '');
    if (allowedSet.has(normalized)) {
      return callback(null, true);
    }

    return callback(new Error(`CORS blocked for origin: ${origin}`));
  };
}

function getCorsOptions() {
  const allowedOrigins = parseCorsOrigins();
  return {
    origin: createCorsOriginChecker(allowedOrigins),
    credentials: true,
  };
}

/**
 * Resolves Express 'trust proxy' setting.
 * Defaults to 1 hop in production (Render, Railway, Fly, Nginx) and false locally.
 */
function resolveTrustProxy(raw = process.env.TRUST_PROXY) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return process.env.NODE_ENV === 'production' ? 1 : false;
  }

  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;

  const hops = Number(normalized);
  if (Number.isInteger(hops) && hops >= 0) {
    return hops;
  }

  return String(raw).trim();
}

module.exports = {
  parseCorsOrigins,
  getCorsOptions,
  resolveTrustProxy,
};

