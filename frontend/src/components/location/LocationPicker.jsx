import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, LocateFixed, MapPin, MapPinned, Navigation, SlidersHorizontal, X } from 'lucide-react';
import { DEFAULT_HUBS, filterDefaultHubs, searchPlacesOnline } from '../../utils/locationSearch';
import { GoogleMapPickerModal } from './GoogleMapPickerModal';

export const PRESET_HUBS = DEFAULT_HUBS;

export function createLocationValue(hub) {
  return {
    address: hub.label,
    coordinates: {
      type: 'Point',
      coordinates: [hub.lng, hub.lat],
    },
  };
}

export function LocationPicker({
  label,
  placeholder,
  value,
  onChange,
  variant = 'pickup',
  partnerLocation = null,
  showGpsQuickAction = false,
  onGpsError,
}) {
  const containerRef = useRef(null);
  const [focused, setFocused] = useState(false);
  const [showCoords, setShowCoords] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [onlineResults, setOnlineResults] = useState([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);

  const address = value?.address || '';
  const lng = value?.coordinates?.coordinates?.[0] ?? '';
  const lat = value?.coordinates?.coordinates?.[1] ?? '';

  useEffect(() => {
    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const isExactPreset = useMemo(() => {
    const q = address.trim().toLowerCase();
    return Boolean(q) && DEFAULT_HUBS.some((h) => h.label.toLowerCase() === q);
  }, [address]);

  // Debounced live search when typing 2+ characters
  useEffect(() => {
    const query = address.trim();
    if (!focused || query.length < 2 || isExactPreset) {
      setOnlineResults([]);
      setSearchingPlaces(false);
      return undefined;
    }

    const controller = new AbortController();
    setSearchingPlaces(true);

    const timer = window.setTimeout(async () => {
      try {
        const results = await searchPlacesOnline(query, { signal: controller.signal, limit: 7 });
        if (!controller.signal.aborted) {
          setOnlineResults(results);
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && !controller.signal.aborted) {
          setOnlineResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearchingPlaces(false);
        }
      }
    }, 320);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [address, focused, isExactPreset]);

  const displayedSuggestions = useMemo(() => {
    const query = address.trim();
    if (!query || isExactPreset) {
      return DEFAULT_HUBS;
    }

    const defaultMatches = filterDefaultHubs(query);
    const seenLabels = new Set(defaultMatches.map((h) => h.label.toLowerCase()));
    const merged = [...defaultMatches];

    for (const item of onlineResults) {
      if (!seenLabels.has(item.label.toLowerCase())) {
        seenLabels.add(item.label.toLowerCase());
        merged.push(item);
      }
    }

    return merged;
  }, [address, isExactPreset, onlineResults]);

  const updateAddress = (nextAddress) => {
    onChange({
      address: nextAddress,
      coordinates: {
        type: 'Point',
        coordinates: [
          typeof lng === 'number' ? lng : Number(lng) || 0,
          typeof lat === 'number' ? lat : Number(lat) || 0,
        ],
      },
    });
  };

  const updateCoords = (nextLng, nextLat) => {
    onChange({
      address,
      coordinates: {
        type: 'Point',
        coordinates: [nextLng, nextLat],
      },
    });
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      onGpsError?.('Browser geolocation is not supported on this device.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        onChange({
          address: address.trim() ? address : 'Current GPS Location',
          coordinates: {
            type: 'Point',
            coordinates: [nextLng, nextLat],
          },
        });
        setLocating(false);
        setFocused(false);
      },
      () => {
        setLocating(false);
        onGpsError?.('Unable to fetch GPS location. Pick a suggested hub or enter coordinates.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const isPickup = variant === 'pickup';

  return (
    <div ref={containerRef} className={`relative ${focused ? 'z-40' : ''}`}>
      <div
        className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition-all ${
          focused
            ? 'border-emerald-600 bg-white ring-2 ring-emerald-500/15'
            : 'border-emerald-950/10 bg-[#f2f7f4] hover:border-emerald-950/20'
        }`}
      >
        {/* Route marker */}
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
          {isPickup ? (
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 ring-4 ring-emerald-100" />
          ) : (
            <MapPin className="h-4 w-4 text-[#0b1f16]" />
          )}
        </span>

        {/* Input */}
        <div className="min-w-0 flex-1">
          {label && (
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {label}
            </label>
          )}
          <input
            type="text"
            value={address}
            onFocus={() => setFocused(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setFocused(false);
            }}
            onChange={(e) => {
              updateAddress(e.target.value);
              setFocused(true);
            }}
            placeholder={placeholder}
            aria-label={label || placeholder}
            className="w-full bg-transparent text-sm font-semibold text-[#0b1f16] placeholder:font-normal placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        {/* Trailing subtle actions */}
        <div className="flex shrink-0 items-center gap-1">
          {address && (
            <button
              type="button"
              onClick={() => {
                updateAddress('');
                setFocused(true);
              }}
              className="rounded-full p-1 text-slate-400 hover:bg-emerald-100/60 hover:text-[#0b1f16]"
              aria-label={`Clear ${label || 'location'}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setFocused(false);
              setShowMap(true);
            }}
            title={`Pick ${label || 'location'} on map`}
            aria-label={`Pick ${label || 'location'} on map`}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-100"
          >
            <MapPinned className="h-4 w-4" />
          </button>
          {showGpsQuickAction && (
            <button
              type="button"
              onClick={handleUseGps}
              disabled={locating}
              title="Use current live GPS location"
              aria-label="Use current live GPS location"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50"
            >
              {locating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LocateFixed className="h-4 w-4" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Focused Hub Suggestions Dropdown */}
      {focused && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-2xl border border-emerald-950/10 bg-white shadow-xl shadow-emerald-950/10">
          <div
            className={`flex flex-col gap-0.5 overflow-y-auto overscroll-contain touch-pan-y py-1 ${
              isPickup ? 'max-h-36 sm:max-h-44 md:max-h-48' : 'max-h-28 sm:max-h-32 md:max-h-36'
            }`}
          >
            {searchingPlaces && (
              <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] font-medium text-emerald-700 sm:px-3.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                Searching places...
              </div>
            )}
            {displayedSuggestions.length === 0 && !searchingPlaces ? (
              <div className="px-3 py-2 text-xs text-slate-500 sm:px-3.5">
                No places found. Try another keyword or pick on the map.
              </div>
            ) : (
              displayedSuggestions.map((hub) => {
                const selected = address === hub.label;
                return (
                  <button
                    key={hub.id || hub.label}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onChange(createLocationValue(hub));
                      setFocused(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors sm:px-3.5 sm:py-2.5 ${
                      selected
                        ? 'bg-emerald-50 font-semibold text-emerald-900'
                        : 'text-[#0b1f16] hover:bg-emerald-50/50'
                    }`}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Navigation
                        className={`h-3.5 w-3.5 shrink-0 ${
                          hub.isLiveResult ? 'text-teal-600' : 'text-emerald-600'
                        }`}
                      />
                      <span className="truncate">{hub.label}</span>
                    </span>
                    <span className="max-w-[38%] shrink-0 truncate text-[11px] text-slate-500 sm:max-w-[44%]">
                      {hub.area}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-[#f6faf7] px-3 py-2 sm:px-3.5">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleUseGps();
              }}
              disabled={locating}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
            >
              {locating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5" />
              )}
              <span>{locating ? 'Locating...' : 'Use GPS'}</span>
            </button>
            <div className="flex items-center gap-2.5 sm:gap-3.5">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setFocused(false);
                  setShowMap(true);
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
              >
                <MapPinned className="h-3.5 w-3.5" />
                <span>Pick on map</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setShowCoords((prev) => !prev);
                  setFocused(false);
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-slate-500 hover:text-[#0b1f16]"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span className="sm:hidden">{showCoords ? 'Hide' : 'Coords'}</span>
                <span className="hidden sm:inline">
                  {showCoords ? 'Hide coordinates' : 'Coordinates'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional Coordinates Drawer */}
      {showCoords && (
        <div className="mt-2 grid grid-cols-2 gap-2 rounded-2xl border border-emerald-950/10 bg-[#f6faf7] p-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Longitude
            </label>
            <input
              type="number"
              step="any"
              value={lng}
              onChange={(e) => updateCoords(Number(e.target.value), Number(lat) || 0)}
              className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-[#0b1f16] focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Latitude
            </label>
            <input
              type="number"
              step="any"
              value={lat}
              onChange={(e) => updateCoords(Number(lng) || 0, Number(e.target.value))}
              className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-[#0b1f16] focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>
      )}
      <GoogleMapPickerModal
        open={showMap}
        onClose={() => setShowMap(false)}
        variant={variant}
        selectedValue={value}
        partnerLocation={partnerLocation}
        onSelect={(nextLocation) => {
          onChange(nextLocation);
          setFocused(false);
        }}
      />
    </div>
  );
}
