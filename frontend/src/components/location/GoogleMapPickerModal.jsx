import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Hand, Loader2, LocateFixed, MapPin, Route, Search } from 'lucide-react';
import { fetchRoadRoute, formatRouteEta } from '../../utils/journeyMapHelpers';
import { loadLeafletSdk } from '../../utils/leafletLoader';
import {
  DEFAULT_HUBS,
  DEFAULT_VZM_CENTER,
  VZM_ZONE_BOUNDS,
  filterDefaultHubs,
  formatPickedCoordinatesLabel,
  reverseGeocodePoint,
  searchPlacesOnline,
} from '../../utils/locationSearch';
import { haversineDistanceMeters } from '../../utils/pickupProximity';
import { Button, Modal } from '../ui/Primitives';

const GOOGLE_MAPS_SCRIPT_ID = 'rideshare-google-maps-sdk';
const GOOGLE_MAPS_CALLBACK = '__rideshareGoogleMapsInit';
const PIN_HOLD_MS = 1000;
const TEARDROP_PATH =
  'M18 2C11.37 2 6 7.37 6 14c0 8.5 12 22 12 22s12-13.5 12-22c0-6.63-5.37-12-12-12z';

let googleMapsLoaderPromise = null;
let googleMapsSessionError = '';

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
    if (existing) existing.remove();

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
      reject(new Error('Could not load Google Maps script.'));
    };

    document.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
}

function parseSavedLocation(loc) {
  const coords = loc?.coordinates?.coordinates;
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]) &&
    (coords[0] !== 0 || coords[1] !== 0)
  ) {
    return {
      lat: coords[1],
      lng: coords[0],
      label: loc.address || formatPickedCoordinatesLabel(coords[1], coords[0]),
    };
  }
  return null;
}

function getInitialPoint(selectedValue) {
  const saved = parseSavedLocation(selectedValue);
  if (saved) {
    return {
      hasSavedCoords: true,
      lat: saved.lat,
      lng: saved.lng,
      label: saved.label,
      area: 'Selected location',
    };
  }

  const busStand = DEFAULT_HUBS[0] || DEFAULT_VZM_CENTER;
  return {
    hasSavedCoords: false,
    lat: busStand.lat,
    lng: busStand.lng,
    label: busStand.label,
    area: busStand.area,
  };
}

function createTeardropLeafletIcon(L, unlocked = false, isDrop = false) {
  const baseColor = isDrop ? '#0b1f16' : '#059669';
  const pinColor = unlocked ? '#0d9488' : baseColor;
  const haloColor = unlocked ? 'rgba(13,148,136,0.42)' : 'rgba(5,150,105,0.25)';
  const scale = unlocked ? 'transform:scale(1.12);transition:transform 150ms ease;' : 'transition:transform 150ms ease;';

  return L.divIcon({
    className: '',
    iconSize: [38, 46],
    iconAnchor: [19, 42],
    html: `
      <div style="position:relative;width:38px;height:46px;cursor:${unlocked ? 'grabbing' : 'pointer'};${scale}">
        <div style="position:absolute;bottom:1px;left:50%;transform:translateX(-50%);width:${unlocked ? 22 : 14}px;height:${unlocked ? 9 : 6}px;border-radius:9999px;background:${haloColor};"></div>
        <svg width="38" height="44" viewBox="0 0 36 42" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 4px 8px rgba(11,31,22,0.34));">
          <path d="${TEARDROP_PATH}" fill="${pinColor}" stroke="#ffffff" stroke-width="2.5"/>
          <circle cx="18" cy="14" r="5" fill="#ffffff"/>
          <circle cx="18" cy="14" r="2.2" fill="${pinColor}"/>
        </svg>
      </div>
    `,
  });
}

function createPartnerBadgeIcon(L, letter, bgColor) {
  return L.divIcon({
    className: '',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bgColor};color:#ffffff;font-weight:800;font-size:12px;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(11,31,22,0.28);">${letter}</div>`,
  });
}

function createGooglePinIcon(Point, unlocked = false, isDrop = false) {
  return {
    path: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z',
    fillColor: unlocked ? '#0d9488' : isDrop ? '#0b1f16' : '#059669',
    fillOpacity: 1,
    strokeColor: '#ffffff',
    strokeWeight: 2,
    scale: unlocked ? 2.15 : 1.9,
    anchor: new Point(12, 22),
  };
}

function getClientCoords(evt) {
  const touch = evt.touches?.[0] || evt.changedTouches?.[0];
  if (touch) return { x: touch.clientX, y: touch.clientY };
  return { x: evt.clientX, y: evt.clientY };
}

function OpenStreetInteractiveMap({
  point,
  partnerPoint,
  variant,
  roadRoute,
  hasSavedInitialCoords,
  onMovePin,
  onUnlockStateChange,
  panToken,
  fitRouteToken,
}) {
  const isDrop = variant === 'destination';
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const routeLayerRef = useRef(null);
  const leafletRef = useRef(null);
  const onMovePinRef = useRef(onMovePin);
  const onUnlockRef = useRef(onUnlockStateChange);
  onMovePinRef.current = onMovePin;
  onUnlockRef.current = onUnlockStateChange;

  const [ready, setReady] = useState(false);
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    let cancelled = false;
    let mapInstance = null;
    let holdTimer = null;
    let pinUnlocked = false;
    let lastDragEndedAt = 0;
    let pressStart = null;
    let cleanupPinEvents = null;

    const canvas = document.createElement('div');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    host.replaceChildren(canvas);

    loadLeafletSdk()
      .then((L) => {
        if (cancelled) return;

        mapInstance = L.map(canvas, {
          center: [point.lat, point.lng],
          zoom: hasSavedInitialCoords ? 15 : 13,
          zoomControl: true,
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(mapInstance);

        const routeLayer = L.layerGroup().addTo(mapInstance);

        if (partnerPoint && hasSavedInitialCoords) {
          mapInstance.fitBounds(
            L.latLngBounds([
              [point.lat, point.lng],
              [partnerPoint.lat, partnerPoint.lng],
            ]),
            { padding: [40, 40], maxZoom: 15 }
          );
        } else if (!hasSavedInitialCoords) {
          mapInstance.fitBounds(VZM_ZONE_BOUNDS, { padding: [24, 24], maxZoom: 14 });
        }

        const marker = L.marker([point.lat, point.lng], {
          icon: createTeardropLeafletIcon(L, false, isDrop),
          draggable: false,
          zIndexOffset: 200,
          title: 'Hold 1s to drag, or tap map to place',
        }).addTo(mapInstance);

        const cancelHoldAndLock = (commitMove = false) => {
          if (holdTimer) {
            window.clearTimeout(holdTimer);
            holdTimer = null;
          }
          pressStart = null;
          if (pinUnlocked) {
            pinUnlocked = false;
            onUnlockRef.current?.(false);
            marker.setIcon(createTeardropLeafletIcon(L, false, isDrop));
            mapInstance.dragging.enable();
            if (commitMove) {
              lastDragEndedAt = Date.now();
              const pos = marker.getLatLng();
              onMovePinRef.current(pos.lat, pos.lng, { shouldPan: false });
            }
          }
        };

        const handlePinDown = (evt) => {
          const coords = getClientCoords(evt);
          pressStart = coords;
          if (holdTimer) window.clearTimeout(holdTimer);

          holdTimer = window.setTimeout(() => {
            holdTimer = null;
            pinUnlocked = true;
            onUnlockRef.current?.(true);
            mapInstance.dragging.disable();
            marker.setIcon(createTeardropLeafletIcon(L, true, isDrop));
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              navigator.vibrate(35);
            }
          }, PIN_HOLD_MS);
        };

        const handleGlobalMove = (evt) => {
          if (!pressStart && !pinUnlocked) return;
          const coords = getClientCoords(evt);

          if (!pinUnlocked) {
            const movedPx = Math.hypot(coords.x - pressStart.x, coords.y - pressStart.y);
            if (movedPx > 10) {
              cancelHoldAndLock(false);
            }
            return;
          }

          if (evt.cancelable) evt.preventDefault();
          const rect = canvas.getBoundingClientRect();
          const clampedX = Math.max(8, Math.min(rect.width - 8, coords.x - rect.left));
          const clampedY = Math.max(8, Math.min(rect.height - 8, coords.y - rect.top));
          const nextLatLng = mapInstance.containerPointToLatLng([clampedX, clampedY]);
          marker.setLatLng(nextLatLng);
        };

        const handleGlobalUp = () => {
          if (pinUnlocked) {
            cancelHoldAndLock(true);
          } else {
            cancelHoldAndLock(false);
          }
        };

        const markerEl = marker.getElement();
        if (markerEl) {
          markerEl.addEventListener('mousedown', handlePinDown);
          markerEl.addEventListener('touchstart', handlePinDown, { passive: true });
        }
        window.addEventListener('mousemove', handleGlobalMove);
        window.addEventListener('touchmove', handleGlobalMove, { passive: false });
        window.addEventListener('mouseup', handleGlobalUp);
        window.addEventListener('touchend', handleGlobalUp);
        window.addEventListener('touchcancel', handleGlobalUp);

        cleanupPinEvents = () => {
          if (holdTimer) window.clearTimeout(holdTimer);
          if (markerEl) {
            markerEl.removeEventListener('mousedown', handlePinDown);
            markerEl.removeEventListener('touchstart', handlePinDown);
          }
          window.removeEventListener('mousemove', handleGlobalMove);
          window.removeEventListener('touchmove', handleGlobalMove);
          window.removeEventListener('mouseup', handleGlobalUp);
          window.removeEventListener('touchend', handleGlobalUp);
          window.removeEventListener('touchcancel', handleGlobalUp);
        };

        mapInstance.on('click', (evt) => {
          if (pinUnlocked || Date.now() - lastDragEndedAt < 250) return;
          onMovePinRef.current(evt.latlng.lat, evt.latlng.lng, { shouldPan: true });
        });

        leafletRef.current = L;
        mapRef.current = mapInstance;
        markerRef.current = marker;
        routeLayerRef.current = routeLayer;
        setReady(true);

        window.requestAnimationFrame(() => mapInstance?.invalidateSize());
        window.setTimeout(() => mapInstance?.invalidateSize(), 200);
      })
      .catch((err) => {
        if (!cancelled) setLoadErr(err?.message || 'Unable to load OpenStreetMap.');
      });

    return () => {
      cancelled = true;
      cleanupPinEvents?.();
      markerRef.current = null;
      routeLayerRef.current = null;
      mapRef.current = null;
      leafletRef.current = null;
      try {
        mapInstance?.remove();
      } catch {
        // Ignore teardown errors
      }
      host.replaceChildren();
    };
  }, []);

  // Draw partner pin + line route whenever Pickup and Drop both exist
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    if (!ready || !L || !map || !routeLayer) return;

    routeLayer.clearLayers();

    if (partnerPoint) {
      const partnerIcon = createPartnerBadgeIcon(
        L,
        isDrop ? 'P' : 'D',
        isDrop ? '#059669' : '#0b1f16'
      );
      L.marker([partnerPoint.lat, partnerPoint.lng], { icon: partnerIcon, zIndexOffset: 100 })
        .bindTooltip(`${isDrop ? 'Pickup' : 'Drop'}: ${partnerPoint.label}`, { direction: 'top' })
        .addTo(routeLayer);

      const linePoints =
        roadRoute?.latLngs?.length >= 2
          ? roadRoute.latLngs
          : [
              [partnerPoint.lat, partnerPoint.lng],
              [point.lat, point.lng],
            ];

      L.polyline(linePoints, {
        color: '#a7f3d0',
        weight: 7,
        opacity: 0.75,
      }).addTo(routeLayer);

      L.polyline(linePoints, {
        color: '#059669',
        weight: 4,
        opacity: 0.9,
      }).addTo(routeLayer);
    }
  }, [ready, partnerPoint, point.lat, point.lng, roadRoute, isDrop]);

  // Sync active pin & fit map bounds to route when requested
  useEffect(() => {
    if (!ready || !markerRef.current || !mapRef.current || !leafletRef.current) return;
    const L = leafletRef.current;
    markerRef.current.setLatLng([point.lat, point.lng]);

    if (partnerPoint && fitRouteToken > 0) {
      mapRef.current.fitBounds(
        L.latLngBounds([
          [partnerPoint.lat, partnerPoint.lng],
          [point.lat, point.lng],
        ]),
        { padding: [44, 44], maxZoom: 15 }
      );
      return;
    }

    if (panToken > 0) {
      if (partnerPoint) {
        mapRef.current.fitBounds(
          L.latLngBounds([
            [partnerPoint.lat, partnerPoint.lng],
            [point.lat, point.lng],
          ]),
          { padding: [44, 44], maxZoom: 15 }
        );
      } else {
        mapRef.current.setView([point.lat, point.lng], Math.max(mapRef.current.getZoom(), 15), {
          animate: true,
        });
      }
    }
  }, [ready, point.lat, point.lng, partnerPoint, panToken, fitRouteToken]);

  if (loadErr) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
        {loadErr}
      </div>
    );
  }

  return (
    <div className="relative isolate overflow-hidden rounded-2xl border border-emerald-950/15 bg-[#f2f7f4]">
      <div ref={hostRef} style={{ width: '100%', height: '280px' }} />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f2f7f4]/85 text-xs font-semibold text-slate-600">
          Loading interactive map...
        </div>
      )}
    </div>
  );
}

function MapPickerContent({
  onClose,
  variant,
  roleLabel,
  selectedValue,
  partnerLocation,
  onSelect,
}) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const isDrop = variant === 'destination';
  const partnerPoint = useMemo(() => parseSavedLocation(partnerLocation), [partnerLocation]);

  const initialRef = useRef(getInitialPoint(selectedValue));
  const userTouchedPinRef = useRef(false);
  const reverseAbortRef = useRef(null);

  const googleHostRef = useRef(null);
  const googleMapRef = useRef(null);
  const googleMarkerRef = useRef(null);
  const googlePartnerMarkerRef = useRef(null);
  const googlePolylineRef = useRef(null);
  const googleCoreRef = useRef(null);

  const [point, setPoint] = useState(() => initialRef.current);
  const [panToken, setPanToken] = useState(() => (partnerPoint ? 1 : 0));
  const [fitRouteToken, setFitRouteToken] = useState(() => (partnerPoint ? 1 : 0));
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [roadRoute, setRoadRoute] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [googleReady, setGoogleReady] = useState(false);
  const [googleError, setGoogleError] = useState(() => googleMapsSessionError);

  const movePinTo = useCallback((lat, lng, { shouldPan = true, customLabel = null, customArea = null } = {}) => {
    const cleanLat = Number(lat.toFixed(6));
    const cleanLng = Number(lng.toFixed(6));

    setPoint((prev) => ({
      ...prev,
      lat: cleanLat,
      lng: cleanLng,
      label: customLabel || formatPickedCoordinatesLabel(cleanLat, cleanLng),
      area: customArea || 'Selected map point',
    }));

    if (shouldPan) {
      setPanToken((n) => n + 1);
    }

    if (customLabel) {
      setResolvingAddress(false);
      return;
    }

    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    setResolvingAddress(true);

    reverseGeocodePoint(cleanLat, cleanLng, { signal: controller.signal })
      .then((resolved) => {
        if (controller.signal.aborted) return;
        setPoint((prev) =>
          Math.abs(prev.lat - cleanLat) < 0.00001 && Math.abs(prev.lng - cleanLng) < 0.00001
            ? { ...prev, label: resolved.label, area: resolved.area }
            : prev
        );
      })
      .catch(() => {
        // Keep coordinate fallback label silently
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setResolvingAddress(false);
        }
      });
  }, []);

  const movePinRef = useRef(movePinTo);
  movePinRef.current = movePinTo;

  // Fetch road route whenever both partnerPoint & point exist
  useEffect(() => {
    if (!partnerPoint) {
      setRoadRoute(null);
      return undefined;
    }
    const pLngLat = isDrop
      ? [partnerPoint.lng, partnerPoint.lat]
      : [point.lng, point.lat];
    const dLngLat = isDrop
      ? [point.lng, point.lat]
      : [partnerPoint.lng, partnerPoint.lat];

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchRoadRoute(pLngLat, dLngLat, { signal: controller.signal })
        .then((route) => {
          if (!controller.signal.aborted) setRoadRoute(route);
        })
        .catch(() => {});
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [partnerPoint, point.lat, point.lng, isDrop]);

  const routeDistanceLabel = useMemo(() => {
    if (!partnerPoint) return '';
    if (roadRoute?.distanceMeters) {
      return formatRouteEta(roadRoute.distanceMeters, roadRoute.durationSeconds);
    }
    const meters = Math.round(
      haversineDistanceMeters([partnerPoint.lng, partnerPoint.lat], [point.lng, point.lat])
    );
    return formatRouteEta(meters, 0);
  }, [partnerPoint, roadRoute, point.lat, point.lng]);

  // Auto-snap to live GPS if no previous coords saved and no partner point
  useEffect(() => {
    if (initialRef.current.hasSavedCoords) return undefined;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return undefined;

    let active = true;
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!active || userTouchedPinRef.current) return;
        setLocatingGps(false);
        movePinRef.current(pos.coords.latitude, pos.coords.longitude, { shouldPan: true });
      },
      () => {
        if (active) setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 3500, maximumAge: 15000 }
    );

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      reverseAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return undefined;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const local = filterDefaultHubs(trimmed);
        const live = await searchPlacesOnline(trimmed, { signal: controller.signal, limit: 5 });
        if (controller.signal.aborted) return;
        const seen = new Set(local.map((h) => h.label.toLowerCase()));
        const combined = [...local];
        for (const item of live) {
          if (!seen.has(item.label.toLowerCase())) {
            seen.add(item.label.toLowerCase());
            combined.push(item);
          }
        }
        setSearchResults(combined);
      } catch {
        if (!controller.signal.aborted) setSearchResults(filterDefaultHubs(trimmed));
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  // Mount Google Maps (when API key is active) with 1s hold-to-drag & route polyline
  useEffect(() => {
    const host = googleHostRef.current;
    if (!apiKey || googleError || !host) return undefined;

    let cancelled = false;
    let rafId = null;
    let watchdogTimer = null;
    let holdTimer = null;
    let gUnlocked = false;
    const listeners = [];
    const mapDiv = document.createElement('div');
    mapDiv.style.width = '100%';
    mapDiv.style.height = '100%';
    host.replaceChildren(mapDiv);

    const prevAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      const msg = 'Google Maps unavailable for this key.';
      googleMapsSessionError = msg;
      if (!cancelled) {
        setGoogleError(msg);
        setGoogleReady(false);
      }
      if (typeof prevAuthFailure === 'function') prevAuthFailure();
    };

    async function initGoogleMap() {
      try {
        await loadGoogleMapsSdk(apiKey);
        if (cancelled) return;

        const [{ Map, Polyline }, { Marker }, { LatLngBounds, Point }] = await Promise.all([
          window.google.maps.importLibrary('maps'),
          window.google.maps.importLibrary('marker'),
          window.google.maps.importLibrary('core'),
        ]);
        if (cancelled) return;

        googleCoreRef.current = { Polyline, LatLngBounds, Point };

        const map = new Map(mapDiv, {
          center: { lat: initialRef.current.lat, lng: initialRef.current.lng },
          zoom: initialRef.current.hasSavedCoords ? 15 : 13,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });

        const marker = new Marker({
          position: { lat: initialRef.current.lat, lng: initialRef.current.lng },
          map,
          draggable: false,
          icon: createGooglePinIcon(Point, false, isDrop),
          zIndex: 20,
          title: 'Hold 1s to drag, or tap map to place',
        });

        let partnerMarker = null;
        if (partnerPoint) {
          partnerMarker = new Marker({
            position: { lat: partnerPoint.lat, lng: partnerPoint.lng },
            map,
            label: {
              text: isDrop ? 'P' : 'D',
              color: '#ffffff',
              fontSize: '11px',
              fontWeight: '700',
            },
            zIndex: 10,
            title: isDrop ? 'Pickup' : 'Destination',
          });
        }

        const polyline = new Polyline({
          map,
          path: [],
          strokeColor: '#059669',
          strokeOpacity: 0.9,
          strokeWeight: 4,
        });

        const clearHold = () => {
          if (holdTimer) {
            window.clearTimeout(holdTimer);
            holdTimer = null;
          }
        };

        listeners.push(
          marker.addListener('mousedown', () => {
            clearHold();
            holdTimer = window.setTimeout(() => {
              holdTimer = null;
              gUnlocked = true;
              setPinUnlocked(true);
              marker.setDraggable(true);
              marker.setIcon(createGooglePinIcon(Point, true, isDrop));
              if (typeof navigator !== 'undefined' && navigator.vibrate) {
                navigator.vibrate(35);
              }
            }, PIN_HOLD_MS);
          })
        );
        listeners.push(
          marker.addListener('mouseup', () => {
            clearHold();
            if (gUnlocked) {
              gUnlocked = false;
              setPinUnlocked(false);
              marker.setDraggable(false);
              marker.setIcon(createGooglePinIcon(Point, false, isDrop));
            }
          })
        );
        listeners.push(
          marker.addListener('dragend', (evt) => {
            clearHold();
            gUnlocked = false;
            setPinUnlocked(false);
            marker.setDraggable(false);
            marker.setIcon(createGooglePinIcon(Point, false, isDrop));
            userTouchedPinRef.current = true;
            movePinRef.current(evt.latLng.lat(), evt.latLng.lng(), { shouldPan: false });
          })
        );
        listeners.push(map.addListener('dragstart', clearHold));
        listeners.push(
          map.addListener('click', (evt) => {
            userTouchedPinRef.current = true;
            movePinRef.current(evt.latLng.lat(), evt.latLng.lng(), { shouldPan: true });
          })
        );

        googleMapRef.current = map;
        googleMarkerRef.current = marker;
        googlePartnerMarkerRef.current = partnerMarker;
        googlePolylineRef.current = polyline;

        const markLoaded = () => {
          if (cancelled) return;
          if (mapDiv.querySelector('.gm-err-container')) {
            googleMapsSessionError = 'Google Maps blocked rendering.';
            setGoogleError(googleMapsSessionError);
            setGoogleReady(false);
            return;
          }
          setGoogleReady(true);
        };

        listeners.push(map.addListener('tilesloaded', markLoaded));
        listeners.push(map.addListener('idle', markLoaded));

        rafId = window.requestAnimationFrame(() => {
          if (cancelled) return;
          window.google?.maps?.event?.trigger(map, 'resize');
          if (partnerPoint) {
            const bounds = new LatLngBounds();
            bounds.extend({ lat: partnerPoint.lat, lng: partnerPoint.lng });
            bounds.extend({ lat: initialRef.current.lat, lng: initialRef.current.lng });
            map.fitBounds(bounds, 44);
          } else if (!initialRef.current.hasSavedCoords) {
            const bounds = new LatLngBounds(
              { lat: VZM_ZONE_BOUNDS[0][0], lng: VZM_ZONE_BOUNDS[0][1] },
              { lat: VZM_ZONE_BOUNDS[1][0], lng: VZM_ZONE_BOUNDS[1][1] }
            );
            map.fitBounds(bounds, 32);
          }
        });

        watchdogTimer = window.setTimeout(() => {
          if (cancelled) return;
          if (mapDiv.querySelector('.gm-err-container') || !mapDiv.querySelector('.gm-style')) {
            googleMapsSessionError = 'Google Maps unavailable.';
            setGoogleError(googleMapsSessionError);
            setGoogleReady(false);
          } else {
            setGoogleReady(true);
          }
        }, 5000);
      } catch (err) {
        if (!cancelled) {
          setGoogleError(err?.message || 'Google Maps unavailable.');
          setGoogleReady(false);
        }
      }
    }

    initGoogleMap();

    return () => {
      cancelled = true;
      window.gm_authFailure = prevAuthFailure;
      if (holdTimer) window.clearTimeout(holdTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (watchdogTimer !== null) window.clearTimeout(watchdogTimer);
      listeners.forEach((l) => l?.remove?.());
      googleMarkerRef.current?.setMap?.(null);
      googlePartnerMarkerRef.current?.setMap?.(null);
      googlePolylineRef.current?.setMap?.(null);
      googleMarkerRef.current = null;
      googlePartnerMarkerRef.current = null;
      googlePolylineRef.current = null;
      googleCoreRef.current = null;
      googleMapRef.current = null;
      host.replaceChildren();
    };
  }, [apiKey, googleError, isDrop, partnerPoint]);

  useEffect(() => {
    if (!googleReady || !googleMarkerRef.current || !googleMapRef.current || !googleCoreRef.current) {
      return;
    }
    const { LatLngBounds } = googleCoreRef.current;
    const pos = { lat: point.lat, lng: point.lng };
    googleMarkerRef.current.setPosition(pos);

    if (googlePolylineRef.current) {
      if (partnerPoint) {
        const path =
          roadRoute?.latLngs?.length >= 2
            ? roadRoute.latLngs.map(([lat, lng]) => ({ lat, lng }))
            : [{ lat: partnerPoint.lat, lng: partnerPoint.lng }, pos];
        googlePolylineRef.current.setPath(path);
      } else {
        googlePolylineRef.current.setPath([]);
      }
    }

    if (partnerPoint && (fitRouteToken > 0 || panToken > 0)) {
      const bounds = new LatLngBounds();
      bounds.extend({ lat: partnerPoint.lat, lng: partnerPoint.lng });
      bounds.extend(pos);
      googleMapRef.current.fitBounds(bounds, 44);
    } else if (panToken > 0) {
      googleMapRef.current.panTo(pos);
      if ((googleMapRef.current.getZoom?.() || 0) < 15) {
        googleMapRef.current.setZoom(15);
      }
    }
  }, [googleReady, point.lat, point.lng, partnerPoint, roadRoute, panToken, fitRouteToken]);

  const handleUseMyGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    userTouchedPinRef.current = true;
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        movePinTo(pos.coords.latitude, pos.coords.longitude, { shouldPan: true });
      },
      () => {
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  };

  const handleConfirm = () => {
    onSelect({
      address: point.label || formatPickedCoordinatesLabel(point.lat, point.lng),
      coordinates: {
        type: 'Point',
        coordinates: [point.lng, point.lat],
      },
    });
    onClose();
  };

  const useLeaflet = !apiKey || Boolean(googleError);

  return (
    <div className="space-y-3">
      {/* Quick Search Inside Map Modal */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search any place to jump map (e.g. Vizianagaram, Fort)..."
          className="h-9 w-full rounded-xl border border-emerald-950/10 bg-[#f2f7f4] pl-8 pr-3 text-xs text-[#0b1f16] placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
        />
        {(searching || searchResults.length > 0) && searchQuery.trim().length >= 2 && (
          <div className="absolute inset-x-0 top-full z-[1200] mt-1 max-h-36 overflow-y-auto overscroll-contain rounded-xl border border-emerald-950/10 bg-white shadow-lg">
            {searching ? (
              <div className="flex items-center gap-2 px-3 py-2 text-[11px] text-emerald-700">
                <Loader2 className="h-3 w-3 animate-spin" />
                Searching places...
              </div>
            ) : (
              searchResults.map((place) => (
                <button
                  key={place.id || place.label}
                  type="button"
                  onClick={() => {
                    userTouchedPinRef.current = true;
                    movePinTo(place.lat, place.lng, {
                      shouldPan: true,
                      customLabel: place.label,
                      customArea: place.area,
                    });
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-emerald-50"
                >
                  <span className="truncate font-semibold text-[#0b1f16]">{place.label}</span>
                  <span className="ml-2 max-w-[45%] shrink-0 truncate text-[10px] text-slate-500">
                    {place.area}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Interactive Map Canvas */}
      <div className="relative">
        {useLeaflet ? (
          <OpenStreetInteractiveMap
            point={point}
            partnerPoint={partnerPoint}
            variant={variant}
            roadRoute={roadRoute}
            hasSavedInitialCoords={initialRef.current.hasSavedCoords}
            onMovePin={(lat, lng, opts) => {
              userTouchedPinRef.current = true;
              movePinTo(lat, lng, opts);
            }}
            onUnlockStateChange={setPinUnlocked}
            panToken={panToken}
            fitRouteToken={fitRouteToken}
          />
        ) : (
          <div className="relative overflow-hidden rounded-2xl border border-emerald-950/15 bg-[#f2f7f4]">
            <div ref={googleHostRef} style={{ width: '100%', height: '280px' }} />
            {!googleReady && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#f2f7f4]/85 text-xs font-semibold text-slate-600">
                Loading Google Maps...
              </div>
            )}
          </div>
        )}

        {/* Route Distance / ETA Pill when partner point exists */}
        {routeDistanceLabel && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[1100]">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10">
              <Route className="h-3 w-3 text-emerald-600" />
              {routeDistanceLabel}
            </span>
          </div>
        )}

        {/* Map Corner Quick Controls */}
        <div className="absolute right-2.5 top-2.5 z-[1100] flex flex-wrap justify-end gap-1.5">
          <button
            type="button"
            onClick={handleUseMyGps}
            disabled={locatingGps}
            className="inline-flex items-center gap-1 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10 hover:bg-emerald-50 disabled:opacity-60"
            title="Move marker to current live GPS location"
          >
            {locatingGps ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5 text-emerald-600" />
            )}
            My GPS
          </button>
          {partnerPoint ? (
            <button
              type="button"
              onClick={() => setFitRouteToken((n) => n + 1)}
              className="inline-flex items-center gap-1 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10 hover:bg-emerald-50"
              title="Fit map to Pickup and Drop route"
            >
              <Route className="h-3.5 w-3.5 text-emerald-600" />
              Fit route
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                userTouchedPinRef.current = true;
                const vzm = DEFAULT_HUBS[0];
                movePinTo(vzm.lat, vzm.lng, {
                  shouldPan: true,
                  customLabel: vzm.label,
                  customArea: vzm.area,
                });
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10 hover:bg-emerald-50"
              title="Reset marker to Vizianagaram zone"
            >
              <Compass className="h-3.5 w-3.5 text-emerald-600" />
              VZM
            </button>
          )}
        </div>

        {/* Live Hold-to-Drag Status Banner */}
        {pinUnlocked && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-[1100] -translate-x-1/2 whitespace-nowrap rounded-full bg-teal-700 px-3 py-1 text-[11px] font-bold text-white shadow-md">
            Pin unlocked — drag to exact spot
          </div>
        )}
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <Hand className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
        <span>
          <strong className="text-[#0b1f16]">Hold pin 1s</strong> to drag smoothly (normal swipes pan map) · <strong className="text-[#0b1f16]">Tap</strong> any spot to place.
        </span>
      </p>

      {/* Picked Summary + Confirm Footer */}
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#0b1f16]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span className="truncate">{point.label}</span>
          </p>
          <p className="mt-0.5 truncate pl-5 text-[10px] text-slate-500">
            {resolvingAddress
              ? 'Resolving place name...'
              : `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}${point.area ? ` · ${point.area}` : ''}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={handleConfirm}>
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
  partnerLocation = null,
  onSelect,
}) {
  const isPickup = variant === 'pickup';
  const roleLabel = isPickup ? 'Pickup' : 'Destination';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Select ${roleLabel} on Map`}
      subtitle="Move & zoom freely, tap to drop the pin, or hold the pin for 1s to drag."
    >
      <MapErrorBoundary
        key={`${variant}-${open ? 'open' : 'closed'}`}
        fallback={() => (
          <div className="space-y-2 text-xs text-slate-600">
            <p>Unable to load interactive map right now.</p>
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        )}
      >
        <MapPickerContent
          onClose={onClose}
          variant={variant}
          roleLabel={roleLabel}
          selectedValue={selectedValue}
          partnerLocation={partnerLocation}
          onSelect={onSelect}
        />
      </MapErrorBoundary>
    </Modal>
  );
}
