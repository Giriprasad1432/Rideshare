import { Component, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, MapPin } from 'lucide-react';
import { Button, Modal } from '../ui/Primitives';
import { MAP_LOCATIONS } from './mapLocations';

const GOOGLE_MAPS_SCRIPT_ID = 'rideshare-google-maps-sdk';
const GOOGLE_MAPS_CALLBACK = '__rideshareGoogleMapsInit';
const LEAFLET_CSS_ID = 'rideshare-leaflet-css';
const LEAFLET_JS_ID = 'rideshare-leaflet-js';
const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_CSS_INTEGRITY = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const LEAFLET_JS_INTEGRITY = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';

const PIN_SVG_PATH =
  'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z';

let googleMapsLoaderPromise = null;
let googleMapsSessionError = '';
let leafletLoaderPromise = null;

class MapErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="space-y-3">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <p className="font-bold">Map viewer error</p>
            <p className="mt-1 break-words text-amber-800">
              {this.state.error.message || 'Unable to render map component.'}
            </p>
          </div>
          {this.props.fallback?.(this.state.error)}
        </div>
      );
    }
    return this.props.children;
  }
}

function loadGoogleMapsSdk(apiKey) {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Maps can only load in a browser.'));
  }

  if (window.google?.maps?.importLibrary) {
    return Promise.resolve(window.google.maps);
  }

  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(GOOGLE_MAPS_SCRIPT_ID);
    if (existing) {
      existing.remove();
    }

    const timeoutId = window.setTimeout(() => {
      googleMapsLoaderPromise = null;
      delete window[GOOGLE_MAPS_CALLBACK];
      reject(new Error('Timed out while loading Google Maps SDK.'));
    }, 10000);

    window[GOOGLE_MAPS_CALLBACK] = () => {
      window.clearTimeout(timeoutId);
      delete window[GOOGLE_MAPS_CALLBACK];
      if (window.google?.maps?.importLibrary) {
        resolve(window.google.maps);
      } else {
        googleMapsLoaderPromise = null;
        reject(new Error('Google Maps SDK loaded without importLibrary support.'));
      }
    };

    const script = document.createElement('script');
    script.id = GOOGLE_MAPS_SCRIPT_ID;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&v=weekly&loading=async&callback=${GOOGLE_MAPS_CALLBACK}`;
    script.async = true;
    script.defer = true;

    script.onerror = () => {
      window.clearTimeout(timeoutId);
      delete window[GOOGLE_MAPS_CALLBACK];
      googleMapsLoaderPromise = null;
      script.remove();
      reject(new Error('Could not load Google Maps script. Check your network or API key.'));
    };

    document.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
}

function loadLeafletSdk() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Map can only load in a browser.'));
  }

  if (window.L?.map) {
    return Promise.resolve(window.L);
  }

  if (leafletLoaderPromise) {
    return leafletLoaderPromise;
  }

  leafletLoaderPromise = new Promise((resolve, reject) => {
    const ensureCss = new Promise((resCss) => {
      if (document.getElementById(LEAFLET_CSS_ID)) {
        resCss();
        return;
      }
      const link = document.createElement('link');
      link.id = LEAFLET_CSS_ID;
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS_URL;
      link.integrity = LEAFLET_CSS_INTEGRITY;
      link.crossOrigin = '';
      link.onload = () => resCss();
      link.onerror = () => resCss();
      document.head.appendChild(link);
    });

    const ensureJs = new Promise((resJs, rejJs) => {
      if (window.L?.map) {
        resJs(window.L);
        return;
      }
      const existing = document.getElementById(LEAFLET_JS_ID);
      if (existing) {
        existing.remove();
      }
      const script = document.createElement('script');
      script.id = LEAFLET_JS_ID;
      script.src = LEAFLET_JS_URL;
      script.integrity = LEAFLET_JS_INTEGRITY;
      script.crossOrigin = '';
      script.async = true;
      script.onload = () => {
        if (window.L?.map) {
          resJs(window.L);
        } else {
          rejJs(new Error('Interactive map library failed to initialize.'));
        }
      };
      script.onerror = () => {
        script.remove();
        rejJs(new Error('Could not load map tiles library.'));
      };
      document.head.appendChild(script);
    });

    Promise.all([ensureCss, ensureJs])
      .then(([, L]) => resolve(L))
      .catch((err) => {
        leafletLoaderPromise = null;
        reject(err);
      });
  });

  return leafletLoaderPromise;
}

function findMatchingMapLocation(value) {
  if (!value || typeof value !== 'object') return null;
  const address = typeof value.address === 'string' ? value.address.trim().toLowerCase() : '';
  const coords = value.coordinates?.coordinates;

  if (address) {
    const byName = MAP_LOCATIONS.find((loc) => loc.label.toLowerCase() === address);
    if (byName) return byName;
  }

  if (Array.isArray(coords) && coords.length === 2) {
    const [lng, lat] = coords;
    if (Number.isFinite(lng) && Number.isFinite(lat)) {
      const byCoords = MAP_LOCATIONS.find(
        (loc) => Math.abs(loc.lng - lng) < 0.0005 && Math.abs(loc.lat - lat) < 0.0005
      );
      if (byCoords) return byCoords;
    }
  }

  return null;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function createPinIcon(Point, isSelected) {
  return {
    path: PIN_SVG_PATH,
    fillColor: isSelected ? '#059669' : '#0b1f16',
    fillOpacity: 1,
    strokeColor: '#ffffff',
    strokeWeight: 2,
    scale: isSelected ? 1.85 : 1.5,
    anchor: new Point(12, 22),
    labelOrigin: new Point(12, 9.5),
  };
}

function createLeafletDivIcon(L, index, isSelected) {
  const bg = isSelected ? '#059669' : '#0b1f16';
  const size = isSelected ? 34 : 28;
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -size],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#ffffff;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;font-family:Manrope,sans-serif;font-weight:800;font-size:12px;">${index + 1}</div>`,
  });
}

function LeafletFallbackMap({ selectedLoc, onPick }) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  const [ready, setReady] = useState(false);
  const [fallbackError, setFallbackError] = useState('');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    let cancelled = false;
    let mapInstance = null;
    const mapDiv = document.createElement('div');
    mapDiv.style.width = '100%';
    mapDiv.style.height = '100%';
    host.appendChild(mapDiv);

    loadLeafletSdk()
      .then((L) => {
        if (cancelled) return;

        const first = MAP_LOCATIONS[0] || { lat: 18.1067, lng: 83.4084 };
        mapInstance = L.map(mapDiv, {
          center: [first.lat, first.lng],
          zoom: 13,
          zoomControl: true,
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(mapInstance);

        const latLngs = [];
        const entries = MAP_LOCATIONS.map((loc, index) => {
          const latLng = [loc.lat, loc.lng];
          latLngs.push(latLng);

          const marker = L.marker(latLng, {
            icon: createLeafletDivIcon(L, index, false),
            title: loc.label,
          }).addTo(mapInstance);

          marker.bindPopup(
            `<div style="font-family:Manrope,sans-serif;">
              <strong style="color:#0b1f16;font-size:12px;">${escapeHtml(loc.label)}</strong><br/>
              <span style="color:#475569;font-size:11px;">${escapeHtml(loc.area)}</span>
            </div>`
          );

          marker.on('click', () => {
            onPickRef.current(loc);
          });

          return { loc, index, marker };
        });

        if (latLngs.length > 1) {
          mapInstance.fitBounds(L.latLngBounds(latLngs).pad(0.28));
        }

        mapRef.current = mapInstance;
        markersRef.current = entries;
        setReady(true);

        window.requestAnimationFrame(() => {
          try {
            mapInstance?.invalidateSize();
          } catch {
            // Ignore resize if unmounted
          }
        });
        window.setTimeout(() => {
          try {
            mapInstance?.invalidateSize();
          } catch {
            // Ignore resize if unmounted
          }
        }, 200);
      })
      .catch((err) => {
        if (!cancelled) {
          setFallbackError(err.message || 'Unable to load fallback map.');
        }
      });

    return () => {
      cancelled = true;
      markersRef.current = [];
      mapRef.current = null;
      try {
        if (mapInstance) {
          mapInstance.remove();
        }
      } catch {
        // Ignore Leaflet teardown errors
      }
      try {
        mapDiv.remove();
      } catch {
        // Ignore DOM removal errors
      }
    };
  }, []);

  useEffect(() => {
    if (!ready || !window.L || !mapRef.current) return;
    try {
      const L = window.L;
      for (const entry of markersRef.current) {
        const isSelected = selectedLoc?.id === entry.loc.id;
        entry.marker.setIcon(createLeafletDivIcon(L, entry.index, isSelected));
        if (isSelected) {
          entry.marker.openPopup();
        }
      }
    } catch {
      // Ignore marker update errors during teardown
    }
  }, [ready, selectedLoc]);

  if (fallbackError) {
    return null;
  }

  return (
    <div className="relative isolate overflow-hidden rounded-2xl border border-emerald-950/15 bg-[#f2f7f4]">
      <div ref={hostRef} style={{ width: '100%', height: '240px' }} />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f2f7f4]/85 text-xs font-semibold text-slate-600">
          Loading interactive map...
        </div>
      )}
    </div>
  );
}

function LocationButtons({ selectedLoc, onSelectLoc }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
        Map Locations
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {MAP_LOCATIONS.map((loc, index) => {
          const isSelected = selectedLoc?.id === loc.id;
          return (
            <button
              key={loc.id}
              type="button"
              onClick={() => onSelectLoc(loc)}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-left transition-all ${
                isSelected
                  ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/15'
                  : 'border-emerald-950/10 bg-[#f6faf7] hover:border-emerald-300 hover:bg-emerald-50/40'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${
                    isSelected ? 'bg-emerald-600' : 'bg-[#0b1f16]'
                  }`}
                >
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[#0b1f16]">{loc.label}</p>
                  <p className="truncate text-[10px] text-slate-500">{loc.area}</p>
                </div>
              </div>
              {isSelected && <Check className="h-4 w-4 shrink-0 text-emerald-600" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function GoogleMapPickerContent({ onClose, roleLabel, selectedValue, onSelect }) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const infoWindowRef = useRef(null);
  const coreRef = useRef(null);
  const markerEntriesRef = useRef([]);

  const [selectedLoc, setSelectedLoc] = useState(() => findMatchingMapLocation(selectedValue));
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(() => googleMapsSessionError);

  useEffect(() => {
    const host = mapContainerRef.current;
    if (!apiKey || mapError || !host) {
      return undefined;
    }

    let cancelled = false;
    let rafId = null;
    let watchdogTimer = null;
    const listeners = [];
    const mapDiv = document.createElement('div');
    mapDiv.style.width = '100%';
    mapDiv.style.height = '100%';
    host.appendChild(mapDiv);

    const previousAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      const msg =
        'Google Maps rejected this API key (check Maps JavaScript API, Billing, or referrer restrictions in Google Cloud Console).';
      googleMapsSessionError = msg;
      if (!cancelled) {
        setMapError(msg);
        setMapReady(false);
      }
      if (typeof previousAuthFailure === 'function') {
        previousAuthFailure();
      }
    };

    async function initMap() {
      try {
        await loadGoogleMapsSdk(apiKey);
        if (cancelled) return;

        const [{ Map, InfoWindow }, { Marker }, { LatLngBounds, Point }] = await Promise.all([
          window.google.maps.importLibrary('maps'),
          window.google.maps.importLibrary('marker'),
          window.google.maps.importLibrary('core'),
        ]);

        if (cancelled) return;

        const fallbackCenter = MAP_LOCATIONS[0] || { lat: 18.1067, lng: 83.4084 };
        const map = new Map(mapDiv, {
          center: { lat: fallbackCenter.lat, lng: fallbackCenter.lng },
          zoom: 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });

        const infoWindow = new InfoWindow();
        const bounds = new LatLngBounds();

        const entries = MAP_LOCATIONS.map((loc, index) => {
          const position = { lat: loc.lat, lng: loc.lng };
          bounds.extend(position);

          const marker = new Marker({
            position,
            map,
            title: loc.label,
            label: {
              text: String(index + 1),
              color: '#ffffff',
              fontSize: '11px',
              fontWeight: '700',
            },
            icon: createPinIcon(Point, false),
          });

          listeners.push(
            marker.addListener('click', () => {
              setSelectedLoc(loc);
            })
          );

          return { loc, marker };
        });

        mapRef.current = map;
        infoWindowRef.current = infoWindow;
        coreRef.current = { Point };
        markerEntriesRef.current = entries;

        const markLoaded = () => {
          if (cancelled) return;
          if (mapDiv.querySelector('.gm-err-container')) {
            const msg =
              'Google Maps blocked rendering with this API key (check Maps JavaScript API & Billing in Google Cloud Console).';
            googleMapsSessionError = msg;
            setMapError(msg);
            setMapReady(false);
            return;
          }
          setMapReady(true);
        };

        listeners.push(map.addListener('tilesloaded', markLoaded));
        listeners.push(map.addListener('idle', markLoaded));

        rafId = window.requestAnimationFrame(() => {
          if (cancelled) return;
          try {
            window.google?.maps?.event?.trigger(map, 'resize');
            if (MAP_LOCATIONS.length > 1) {
              map.fitBounds(bounds, 48);
            } else {
              map.setCenter({ lat: fallbackCenter.lat, lng: fallbackCenter.lng });
            }
          } catch {
            // Ignore resize errors if unmounted
          }
        });

        watchdogTimer = window.setTimeout(() => {
          if (cancelled) return;
          if (mapDiv.querySelector('.gm-err-container')) {
            const msg =
              'Google Maps API key/billing error. Using interactive OpenStreetMap below.';
            googleMapsSessionError = msg;
            setMapError(msg);
            setMapReady(false);
          } else if (mapDiv.querySelector('.gm-style')) {
            setMapReady(true);
          } else {
            const msg =
              'Google Maps did not render (check Maps JavaScript API, Billing, or network). Using interactive OpenStreetMap below.';
            googleMapsSessionError = msg;
            setMapError(msg);
            setMapReady(false);
          }
        }, 5000);
      } catch (err) {
        if (!cancelled) {
          setMapError(err.message || 'Unable to load Google Maps.');
          setMapReady(false);
        }
      }
    }

    initMap();

    return () => {
      cancelled = true;
      window.gm_authFailure = previousAuthFailure;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (watchdogTimer !== null) {
        window.clearTimeout(watchdogTimer);
      }
      for (const listener of listeners) {
        try {
          listener?.remove?.();
        } catch {
          // Ignore listener cleanup errors
        }
      }
      for (const entry of markerEntriesRef.current) {
        try {
          entry.marker?.setMap?.(null);
        } catch {
          // Ignore marker cleanup errors
        }
      }
      markerEntriesRef.current = [];
      try {
        infoWindowRef.current?.close?.();
      } catch {
        // Ignore infoWindow cleanup errors
      }
      infoWindowRef.current = null;
      coreRef.current = null;
      mapRef.current = null;
      try {
        mapDiv.remove();
      } catch {
        // Ignore DOM removal errors
      }
    };
  }, [apiKey, mapError]);

  useEffect(() => {
    if (!mapReady || !coreRef.current?.Point) return;
    try {
      const { Point } = coreRef.current;
      const infoWindow = infoWindowRef.current;

      let activeEntry = null;
      for (const entry of markerEntriesRef.current) {
        const isSelected = selectedLoc?.id === entry.loc.id;
        entry.marker.setIcon(createPinIcon(Point, isSelected));
        entry.marker.setZIndex(isSelected ? 10 : 1);
        if (isSelected) {
          activeEntry = entry;
        }
      }

      if (activeEntry && infoWindow && mapRef.current) {
        const { loc, marker } = activeEntry;
        infoWindow.setContent(
          `<div style="font-family:Manrope,sans-serif;padding:2px 4px;">
            <div style="font-weight:700;font-size:13px;color:#0b1f16;">${escapeHtml(loc.label)}</div>
            <div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(loc.area)}</div>
          </div>`
        );
        infoWindow.open({ anchor: marker, map: mapRef.current, shouldFocus: false });
        const currentBounds = mapRef.current.getBounds?.();
        const pos = marker.getPosition?.();
        if (currentBounds && pos && !currentBounds.contains(pos)) {
          mapRef.current.panTo(pos);
        }
      } else if (infoWindow) {
        infoWindow.close();
      }
    } catch {
      // Ignore Google Maps marker/infoWindow update errors
    }
  }, [mapReady, selectedLoc]);

  const handleConfirm = () => {
    if (!selectedLoc) return;
    onSelect({
      address: selectedLoc.label,
      coordinates: {
        type: 'Point',
        coordinates: [selectedLoc.lng, selectedLoc.lat],
      },
    });
    onClose();
  };

  const showFallback = !apiKey || Boolean(mapError);

  return (
    <div className="space-y-3">
      {showFallback ? (
        <div key="map-fallback" className="space-y-2.5">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-bold">
                  {mapError
                    ? 'Google Maps unavailable — switched to OpenStreetMap'
                    : 'Google Maps API key needed'}
                </p>
                <p className="break-words text-[11px] text-amber-800">
                  {mapError ||
                    'Add VITE_GOOGLE_MAPS_API_KEY in frontend/.env for Google tiles. You can still pick locations on the map below.'}
                </p>
              </div>
            </div>
          </div>
          <LeafletFallbackMap selectedLoc={selectedLoc} onPick={setSelectedLoc} />
        </div>
      ) : (
        <div
          key="google-map-viewport"
          className="relative overflow-hidden rounded-2xl border border-emerald-950/15 bg-[#f2f7f4]"
        >
          <div ref={mapContainerRef} style={{ width: '100%', height: '260px' }} />
          {!mapReady && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#f2f7f4]/85 text-xs font-semibold text-slate-600">
              Loading Google Maps...
            </div>
          )}
        </div>
      )}

      <LocationButtons selectedLoc={selectedLoc} onSelectLoc={setSelectedLoc} />

      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <div className="min-w-0 text-xs text-slate-600">
          {selectedLoc ? (
            <span className="flex items-center gap-1.5 font-semibold text-[#0b1f16]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span className="truncate">{selectedLoc.label}</span>
            </span>
          ) : (
            <span>Select a pin to set {roleLabel.toLowerCase()}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!selectedLoc} onClick={handleConfirm}>
            Use {roleLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function GoogleMapPickerModal({
  open,
  onClose,
  variant = 'pickup',
  selectedValue,
  onSelect,
}) {
  const isPickup = variant === 'pickup';
  const roleLabel = isPickup ? 'Pickup' : 'Destination';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Select ${roleLabel} on Google Maps`}
      subtitle="Tap a pin on the map or choose one of the locations below."
    >
      <MapErrorBoundary
        key={`${variant}-${open ? 'open' : 'closed'}`}
        fallback={() => (
          <div className="space-y-3">
            <LocationButtons
              selectedLoc={findMatchingMapLocation(selectedValue)}
              onSelectLoc={(loc) => {
                onSelect({
                  address: loc.label,
                  coordinates: {
                    type: 'Point',
                    coordinates: [loc.lng, loc.lat],
                  },
                });
                onClose();
              }}
            />
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        )}
      >
        <GoogleMapPickerContent
          onClose={onClose}
          roleLabel={roleLabel}
          selectedValue={selectedValue}
          onSelect={onSelect}
        />
      </MapErrorBoundary>
    </Modal>
  );
}
