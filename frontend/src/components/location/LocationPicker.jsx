import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Map as MapIcon, MapPin, Navigation, SlidersHorizontal, X } from 'lucide-react';
import { GoogleMapPickerModal } from './GoogleMapPickerModal';

export const PRESET_HUBS = [
  { label: 'Vizianagaram Bus Stand', area: 'Vizianagaram', lng: 83.4084, lat: 18.1067 },
  { label: 'JNTU-GV Campus', area: 'Vizianagaram', lng: 83.3772, lat: 18.1516 },
  { label: 'Vizianagaram Rly Stn', area: 'Vizianagaram', lng: 83.4126, lat: 18.1112 },
  { label: 'Vizag Railway Station', area: 'Visakhapatnam', lng: 83.2899, lat: 17.7215 },
  { label: 'Dwaraka Nagar, Vizag', area: 'Visakhapatnam', lng: 83.305, lat: 17.727 },
  { label: 'MVP Colony, Vizag', area: 'Visakhapatnam', lng: 83.3324, lat: 17.7418 },
];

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
  showGpsQuickAction = false,
  onGpsError,
}) {
  const containerRef = useRef(null);
  const [focused, setFocused] = useState(false);
  const [showCoords, setShowCoords] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);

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

  const filteredHubs = useMemo(() => {
    const query = address.trim().toLowerCase();
    if (!query || PRESET_HUBS.some((h) => h.label.toLowerCase() === query)) {
      return PRESET_HUBS;
    }
    const matches = PRESET_HUBS.filter(
      (h) => h.label.toLowerCase().includes(query) || h.area.toLowerCase().includes(query)
    );
    return matches.length > 0 ? matches : PRESET_HUBS;
  }, [address]);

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
            title={`Select ${label || 'location'} on Google Maps`}
            aria-label={`Select ${label || 'location'} on Google Maps`}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-100"
          >
            <MapIcon className="h-4 w-4" />
          </button>
          {showGpsQuickAction && (
            <button
              type="button"
              onClick={handleUseGps}
              disabled={locating}
              title="Use current GPS location"
              aria-label="Use current GPS location"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50"
            >
              <Crosshair className={`h-4 w-4 ${locating ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Focused Hub Suggestions Dropdown */}
      {focused && (
        <div className=" absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-2xl border border-emerald-950/10 bg-white shadow-xl shadow-emerald-950/10">
          <div
            className={`overflow-y-auto flex flex-col gap-3 overscroll-contain touch-pan-y py-1 ${
              isPickup ? 'max-h-40 md:max-h-42' : 'max-h-24'
            }`}
          >
            {filteredHubs.map((hub) => {
              const selected = address === hub.label;
              return (
                <button
                  key={hub.label}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(createLocationValue(hub));
                    setFocused(false);
                  }}
                  className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-xs transition-colors ${
                    selected
                      ? 'bg-emerald-50 font-semibold text-emerald-900'
                      : 'text-[#0b1f16] hover:bg-emerald-50/50'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Navigation className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span className="truncate">{hub.label}</span>
                  </span>
                  <span className="ml-2 shrink-0 text-[11px] text-slate-500">{hub.area}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-[#f6faf7] px-3.5 py-2 ">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleUseGps();
              }}
              disabled={locating}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {locating ? 'Getting GPS...' : 'Use GPS location'}
            </button>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setFocused(false);
                  setShowMap(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
              >
                <MapIcon className="h-3.5 w-3.5" />
                Pick on map
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setShowCoords((prev) => !prev);
                  setFocused(false);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#0b1f16]"
              >
                <SlidersHorizontal className="h-3 w-3" />
                {showCoords ? 'Hide coordinates' : 'Coordinates'}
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
        onSelect={(nextLocation) => {
          onChange(nextLocation);
          setFocused(false);
        }}
      />
    </div>
  );
}
