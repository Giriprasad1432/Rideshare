export const DEFAULT_HUBS = [
  {
    id: 'vizianagaram-bus-stand',
    label: 'Vizianagaram Bus Stand',
    area: 'Vizianagaram',
    lng: 83.4084,
    lat: 18.1067,
    aliases: ['vzm', 'vizianagaram', 'bus stand', 'rtc', 'complex'],
  },
  {
    id: 'vizianagaram-railway-station',
    label: 'Vizianagaram Railway Station',
    area: 'Vizianagaram',
    lng: 83.4126,
    lat: 18.1112,
    aliases: ['vzm', 'vizianagaram', 'railway', 'rly', 'station', 'train'],
  },
  {
    id: 'jntu-gv-college',
    label: 'JNTU-GV College',
    area: 'Vizianagaram',
    lng: 83.3772,
    lat: 18.1516,
    aliases: ['jntugv', 'jntu', 'college', 'campus', 'vzm', 'vizianagaram'],
  },
];

export const DEFAULT_VZM_CENTER = {
  lat: 18.1124,
  lng: 83.4017,
  label: 'Vizianagaram',
  area: 'Vizianagaram Zone',
};

export const VZM_ZONE_BOUNDS = [
  [18.095, 83.368],
  [18.16, 83.425],
];

export function formatPickedCoordinatesLabel(lat, lng) {
  return `Pinned (${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)})`;
}

export function filterDefaultHubs(rawQuery = '') {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) {
    return DEFAULT_HUBS;
  }
  return DEFAULT_HUBS.filter(
    (hub) =>
      hub.label.toLowerCase().includes(query) ||
      hub.area.toLowerCase().includes(query) ||
      (hub.aliases || []).some((alias) => alias.includes(query) || query.includes(alias))
  );
}

function buildPlaceFromPhotonFeature(feature) {
  const coords = feature?.geometry?.coordinates;
  const props = feature?.properties || {};
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const [lng, lat] = coords;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;

  const primary =
    props.name ||
    [props.housenumber, props.street].filter(Boolean).join(' ') ||
    props.locality ||
    props.district ||
    props.city ||
    props.town ||
    props.village;
  if (!primary) return null;

  const areaParts = [
    props.street && props.street !== primary ? props.street : null,
    props.city || props.town || props.village || props.district || props.county,
    props.state,
  ].filter((part, idx, arr) => Boolean(part) && part !== primary && arr.indexOf(part) === idx);

  return {
    id: `photon-${lng.toFixed(5)}-${lat.toFixed(5)}`,
    label: primary,
    area: areaParts.slice(0, 2).join(', ') || props.country || 'India',
    lng,
    lat,
    isLiveResult: true,
  };
}

function buildPlaceFromNominatimItem(item) {
  const lat = Number(item?.lat);
  const lng = Number(item?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const parts = String(item?.display_name || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  return {
    id: `nom-${lng.toFixed(5)}-${lat.toFixed(5)}`,
    label: parts[0],
    area: parts.slice(1, 3).join(', ') || 'India',
    lng,
    lat,
    isLiveResult: true,
  };
}

function deduplicatePlaces(places) {
  const seen = new Set();
  const out = [];
  for (const place of places) {
    if (!place) continue;
    const key = `${place.label.toLowerCase()}|${place.lat.toFixed(3)},${place.lng.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(place);
  }
  return out;
}

/**
 * Searches real places online via free OpenStreetMap/Photon geocoding,
 * biased around Vizianagaram/Visakhapatnam.
 */
export async function searchPlacesOnline(query, { signal, limit = 7 } = {}) {
  const trimmed = String(query || '').trim();
  if (trimmed.length < 2) return [];

  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      trimmed
    )}&lat=${DEFAULT_VZM_CENTER.lat}&lon=${DEFAULT_VZM_CENTER.lng}&limit=${limit}&lang=en`;
    const res = await fetch(url, { signal });
    if (res.ok) {
      const json = await res.json();
      const features = Array.isArray(json?.features) ? json.features : [];
      const indian = features.filter(
        (f) => String(f?.properties?.countrycode || '').toUpperCase() === 'IN'
      );
      const source = indian.length > 0 ? indian : features;
      const mapped = deduplicatePlaces(source.map(buildPlaceFromPhotonFeature));
      if (mapped.length > 0) {
        return mapped.slice(0, limit);
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=${limit}&viewbox=83.0,18.4,83.8,17.6&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(nomUrl, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        return deduplicatePlaces(rows.map(buildPlaceFromNominatimItem)).slice(0, limit);
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
  }

  return [];
}

/**
 * Resolves a human-readable place name for a picked [lat, lng] point.
 */
export async function reverseGeocodePoint(lat, lng, { signal } = {}) {
  try {
    const url = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&lang=en`;
    const res = await fetch(url, { signal });
    if (res.ok) {
      const json = await res.json();
      const first = json?.features?.[0];
      const parsed = buildPlaceFromPhotonFeature(first);
      if (parsed) {
        return { label: parsed.label, area: parsed.area };
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}`;
    const res = await fetch(nomUrl, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const item = await res.json();
      const parsed = buildPlaceFromNominatimItem(item);
      if (parsed) {
        return { label: parsed.label, area: parsed.area };
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
  }

  return {
    label: formatPickedCoordinatesLabel(lat, lng),
    area: 'Selected map point',
  };
}

