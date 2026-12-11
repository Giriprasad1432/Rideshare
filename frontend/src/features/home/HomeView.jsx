import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Clock,
  Compass,
  FlaskConical,
  Minus,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
  XCircle,
} from 'lucide-react';
import { connectionApi, groupApi, requestApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { GroupCard } from '../../components/groups/GroupCard';
import { LiveJourneyMap } from '../../components/journey/LiveJourneyMap';
import { LocationPicker } from '../../components/location/LocationPicker';
import { PickupProximityModal } from '../../components/location/PickupProximityModal';
import { Badge, Button, Card, EmptyState } from '../../components/ui/Primitives';
import {
  buildSameDayStartIso,
  formatTime,
  getDefaultStartTimeInput,
  isSameDayTimeInPast,
} from '../../utils/formatters';
import { DEV_GPS_MODES, evaluatePickupProximity } from '../../utils/pickupProximity';

const WAIT_OPTIONS = [15, 30, 45, 60];
const MIN_PASSENGERS = 1;
const MAX_PASSENGERS = 8;

const EMPTY_LOCATION = {
  address: '',
  coordinates: {
    type: 'Point',
    coordinates: [0, 0],
  },
};

function hasValidCoordinates(location) {
  const coords = location?.coordinates?.coordinates;
  return (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]) &&
    !(coords[0] === 0 && coords[1] === 0)
  );
}

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function HomeView({
  activeRequest,
  activeGroup,
  onRequestChanged,
  onNavigate,
}) {
  const { isVerified, bootstrapping, openAuthModal } = useAuth();
  const { showToast } = useToast();

  const [pickupLocation, setPickupLocation] = useState(EMPTY_LOCATION);
  const [destination, setDestination] = useState(EMPTY_LOCATION);
  const [startTime, setStartTime] = useState(() => getDefaultStartTimeInput(30));
  const [maxWaitingTime, setMaxWaitingTime] = useState(30);
  const [showWaitOptions, setShowWaitOptions] = useState(false);

  const [passengerCount, setPassengerCount] = useState(1);
  const [passengerInput, setPassengerInput] = useState('1');

  const [submitting, setSubmitting] = useState(false);
  const [checkingLocation, setCheckingLocation] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [availableGroups, setAvailableGroups] = useState([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [joiningGroupId, setJoiningGroupId] = useState(null);

  // Proximity modal state + Dev simulator (compiled out in production)
  const [devSimMode, setDevSimMode] = useState('real');
  const [showDevTools, setShowDevTools] = useState(false);
  const [proximityModalState, setProximityModalState] = useState(null);
  const pendingApprovalRef = useRef(null);

  const loadAvailableGroups = useCallback(async () => {
    setLoadingGroups(true);
    try {
      const data = await groupApi.getAvailable({ limit: 12 });
      setAvailableGroups(data.groups || []);
    } catch {
      setAvailableGroups([]);
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  useEffect(() => {
    if (!bootstrapping) {
      loadAvailableGroups();
    }
  }, [bootstrapping, isVerified, loadAvailableGroups]);

  const setClampedPassengers = (nextCount) => {
    const clamped = Math.min(MAX_PASSENGERS, Math.max(MIN_PASSENGERS, nextCount));
    setPassengerCount(clamped);
    setPassengerInput(String(clamped));
    return clamped;
  };

  const handlePassengerInputChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '');
    if (!digits) {
      setPassengerInput('');
      return;
    }
    const parsed = Number.parseInt(digits, 10);
    if (Number.isNaN(parsed)) return;
    if (parsed < MIN_PASSENGERS) {
      setPassengerInput(digits);
      return;
    }
    setClampedPassengers(parsed);
  };

  const handlePassengerInputBlur = () => {
    const parsed = Number.parseInt(passengerInput, 10);
    if (Number.isNaN(parsed) || parsed < MIN_PASSENGERS) {
      setClampedPassengers(passengerCount || MIN_PASSENGERS);
    } else {
      setClampedPassengers(parsed);
    }
  };

  const handleSwapLocations = () => {
    setPickupLocation(destination);
    setDestination(pickupLocation);
  };

  const getStartIsoOrWarn = () => {
    const expectedDeparture = buildSameDayStartIso(startTime);
    if (!expectedDeparture) {
      showToast({
        type: 'error',
        title: 'Invalid start time',
        message: 'Choose a valid start time for today.',
      });
      return null;
    }
    if (isSameDayTimeInPast(startTime)) {
      showToast({
        type: 'error',
        title: 'Start time in the past',
        message: 'Pick a start time from now onward today.',
      });
      return null;
    }
    return expectedDeparture;
  };

  const resolveExistingState = async () => {
    const [existing, myGroupData] = await Promise.all([
      requestApi.getActive().catch(() => ({ request: null })),
      groupApi.getMy().catch(() => ({ group: null })),
    ]);

    if (myGroupData?.group) {
      return { kind: 'IN_GROUP', group: myGroupData.group };
    }

    if (existing?.request?.status === 'MATCHED') {
      await requestApi.cancel(existing.request._id).catch(() => null);
      return { kind: 'NONE' };
    }

    if (existing?.request?.status === 'SEARCHING') {
      return { kind: 'SEARCHING', request: existing.request };
    }

    return { kind: 'NONE' };
  };

  const closeProximityModal = () => {
    pendingApprovalRef.current = null;
    setProximityModalState(null);
  };

  const runProximityEvaluation = async ({
    targetPickup,
    expectedDepartureIso,
    actionLabel,
    isJoinFlow = false,
    onApproved,
    prevTimeoutAttempts = 0,
  }) => {
    setCheckingLocation(true);
    try {
      const result = await evaluatePickupProximity({
        pickupLocation: targetPickup,
        expectedDepartureIso,
        devSimMode,
      });

      if (result.status === 'OK') {
        closeProximityModal();
        await onApproved({
          userCoordinates: result.userCoordinates,
          pickupNote: null,
        });
        return;
      }

      const nextTimeoutAttempts =
        result.status === 'GPS_TIMEOUT' ? prevTimeoutAttempts + 1 : 0;

      pendingApprovalRef.current = {
        targetPickup,
        expectedDepartureIso,
        actionLabel,
        isJoinFlow,
        onApproved,
        result,
        timeoutAttempts: nextTimeoutAttempts,
      };

      setProximityModalState({
        ...result,
        timeoutAttempts: nextTimeoutAttempts,
        pickupAddress: targetPickup?.address,
        expectedDepartureIso,
        actionLabel,
        isJoinFlow,
      });
    } finally {
      setCheckingLocation(false);
    }
  };

  const submitTravelRequest = async (
    resolvedPassengers,
    expectedDeparture,
    { userCoordinates = null, pickupNote = null } = {}
  ) => {
    setSubmitting(true);
    try {
      const currentState = await resolveExistingState();
      if (currentState.kind === 'IN_GROUP') {
        await onRequestChanged();
        onNavigate('group');
        return;
      }
      if (currentState.kind === 'SEARCHING') {
        showToast({
          type: 'info',
          title: 'Active search resumed',
          message: 'Showing matches for your existing request.',
        });
        await onRequestChanged();
        onNavigate('matching');
        return;
      }

      await requestApi.create({
        pickupLocation,
        destination,
        expectedDeparture,
        maxWaitingTime,
        passengerCount: resolvedPassengers,
        ...(pickupNote ? { pickupNote } : {}),
        ...(userCoordinates ? { userCoordinates } : {}),
      });
      showToast({
        type: 'success',
        title: 'Search started',
        message: 'Looking for compatible groups and travelers.',
      });
      await onRequestChanged();
      onNavigate('matching');
    } catch (error) {
      showToast({ type: 'error', title: 'Could not create request', message: error.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleFindGroupSubmit = async (e) => {
    e.preventDefault();
    const resolvedPassengers = setClampedPassengers(
      Number.parseInt(passengerInput, 10) || passengerCount || MIN_PASSENGERS
    );

    if (!pickupLocation?.address?.trim() || !destination?.address?.trim()) {
      showToast({
        type: 'error',
        title: 'Missing route',
        message: 'Enter both pickup and destination.',
      });
      return;
    }

    if (!hasValidCoordinates(pickupLocation) || !hasValidCoordinates(destination)) {
      showToast({
        type: 'error',
        title: 'Location coordinates needed',
        message: 'Pick a suggested hub, map pin, GPS, or adjust coordinates.',
      });
      return;
    }

    const expectedDeparture = getStartIsoOrWarn();
    if (!expectedDeparture) return;

    await runProximityEvaluation({
      targetPickup: pickupLocation,
      expectedDepartureIso: expectedDeparture,
      actionLabel: 'Search anyway',
      onApproved: async (proximityMeta) => {
        if (!isVerified) {
          openAuthModal({
            reason: 'Sign in with your email to publish your travel request and match with groups.',
            onVerified: () => {
              submitTravelRequest(resolvedPassengers, expectedDeparture, proximityMeta);
            },
          });
          return;
        }
        await submitTravelRequest(resolvedPassengers, expectedDeparture, proximityMeta);
      },
    });
  };

  const handleCancelActiveRequest = async () => {
    if (!activeRequest?._id) return;
    setCancelling(true);
    try {
      await requestApi.cancel(activeRequest._id);
      showToast({ type: 'info', title: 'Travel request cancelled' });
      await onRequestChanged();
      await loadAvailableGroups();
    } catch (error) {
      showToast({ type: 'error', title: 'Cancel failed', message: error.message });
    } finally {
      setCancelling(false);
    }
  };

  const sendJoinRequest = async (
    group,
    { userCoordinates = null, pickupNote = null } = {}
  ) => {
    setJoiningGroupId(group.id);
    try {
      const currentState = await resolveExistingState();
      if (currentState.kind === 'IN_GROUP') {
        showToast({ type: 'info', title: 'Already in a group' });
        await onRequestChanged();
        onNavigate('group');
        return;
      }

      let reqId = currentState.kind === 'SEARCHING' ? currentState.request._id : null;
      if (!reqId) {
        const useFormRoute =
          pickupLocation?.address?.trim() &&
          destination?.address?.trim() &&
          hasValidCoordinates(pickupLocation) &&
          hasValidCoordinates(destination);

        const reqPickup = useFormRoute ? pickupLocation : group.pickupLocation;
        const reqDest = useFormRoute ? destination : group.destination;
        const reqDeparture =
          buildSameDayStartIso(startTime) && !isSameDayTimeInPast(startTime)
            ? buildSameDayStartIso(startTime)
            : group.expectedDeparture || new Date(Date.now() + 30 * 60 * 1000).toISOString();

        const resolvedPassengers = setClampedPassengers(
          Number.parseInt(passengerInput, 10) || passengerCount || MIN_PASSENGERS
        );

        const created = await requestApi.create({
          pickupLocation: reqPickup,
          destination: reqDest,
          expectedDeparture: reqDeparture,
          maxWaitingTime,
          passengerCount: resolvedPassengers,
          ...(pickupNote ? { pickupNote } : {}),
          ...(userCoordinates ? { userCoordinates } : {}),
        });
        reqId = created.request._id;
      }

      await connectionApi.create({
        travelGroupId: group.id,
        travelRequestId: reqId,
      });

      showToast({
        type: 'success',
        title: 'Connection requested',
        message: 'The group will review your request.',
      });
      await onRequestChanged();
      onNavigate('matching');
    } catch (error) {
      showToast({ type: 'error', title: 'Request failed', message: error.message });
    } finally {
      setJoiningGroupId(null);
    }
  };

  const handleJoinPublicGroup = async (group) => {
    if (activeRequest?.status === 'SEARCHING') {
      if (!isVerified) {
        openAuthModal({
          reason: 'Sign in with your email to request joining this group.',
          onVerified: () => sendJoinRequest(group),
        });
        return;
      }
      await sendJoinRequest(group);
      return;
    }

    const useFormRoute =
      pickupLocation?.address?.trim() &&
      destination?.address?.trim() &&
      hasValidCoordinates(pickupLocation) &&
      hasValidCoordinates(destination);
    const targetPickup = useFormRoute ? pickupLocation : group.pickupLocation;
    const targetDeparture =
      buildSameDayStartIso(startTime) && !isSameDayTimeInPast(startTime)
        ? buildSameDayStartIso(startTime)
        : group.expectedDeparture || new Date(Date.now() + 30 * 60 * 1000).toISOString();

    await runProximityEvaluation({
      targetPickup,
      expectedDepartureIso: targetDeparture,
      actionLabel: 'Join anyway',
      isJoinFlow: true,
      onApproved: async (proximityMeta) => {
        if (!isVerified) {
          openAuthModal({
            reason: 'Sign in with your email to request joining this group.',
            onVerified: () => sendJoinRequest(group, proximityMeta),
          });
          return;
        }
        await sendJoinRequest(group, proximityMeta);
      },
    });
  };

  const handleProximityRetry = async () => {
    const pending = pendingApprovalRef.current;
    if (!pending) return;
    await runProximityEvaluation({
      targetPickup: pending.targetPickup,
      expectedDepartureIso: pending.expectedDepartureIso,
      actionLabel: pending.actionLabel,
      isJoinFlow: pending.isJoinFlow,
      onApproved: pending.onApproved,
      prevTimeoutAttempts: pending.timeoutAttempts,
    });
  };

  const handleProximityUseGps = (coords) => {
    setPickupLocation({
      address: 'Current GPS Location',
      coordinates: {
        type: 'Point',
        coordinates: coords,
      },
    });
    closeProximityModal();
    showToast({
      type: 'success',
      title: 'Pickup updated to your GPS',
      message: 'Tap Find a ride share when ready.',
    });
  };

  const handleProximityProceed = async (note) => {
    const pending = pendingApprovalRef.current;
    if (!pending) return;
    closeProximityModal();
    await pending.onApproved({
      userCoordinates: pending.result?.userCoordinates || null,
      pickupNote: note,
    });
  };

  return (
    <div className="space-y-6">
      {/* Main State Card */}
      {activeGroup ? (
        <Card className="rounded-3xl border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-white to-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone="green">Connected · {activeGroup.status}</Badge>
            <span className="text-xs font-medium text-slate-500">
              Start {formatTime(activeGroup.expectedDeparture)}
            </span>
          </div>
          <h2 className="mt-3 break-words text-base font-bold text-[#0b1f16]">
            {activeGroup.pickupLocation?.address} → {activeGroup.destination?.address}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Open My Group to chat with members and track your ride.
          </p>
          <Button className="mt-4 w-full sm:w-auto" onClick={() => onNavigate('group')}>
            Open My Group
            <ArrowRight className="h-4 w-4" />
          </Button>
        </Card>
      ) : activeRequest?.status === 'SEARCHING' ? (
        <Card className="rounded-3xl border-emerald-200 bg-gradient-to-br from-emerald-50/80 to-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone="green">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
              Searching for matches
            </Badge>
            <span className="text-xs font-medium text-slate-500">
              {activeRequest.passengerCount}{' '}
              {activeRequest.passengerCount === 1 ? 'passenger' : 'passengers'} · Start{' '}
              {formatTime(activeRequest.expectedDeparture)}
            </span>
          </div>

          <div className="mt-3 space-y-1">
            <p className="break-words text-sm font-bold text-[#0b1f16]">
              {activeRequest.pickupLocation?.address} → {activeRequest.destination?.address}
            </p>
            {activeRequest.pickupNote && (
              <p className="text-xs font-medium text-emerald-800">
                Note to riders: “{activeRequest.pickupNote}”
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button className="flex-1 sm:flex-none" onClick={() => onNavigate('matching')}>
              <Search className="h-4 w-4" />
              View Matches
            </Button>
            <Button
              variant="outline"
              loading={cancelling}
              onClick={handleCancelActiveRequest}
            >
              <XCircle className="h-4 w-4" />
              Cancel
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="rounded-3xl border-emerald-950/10 bg-white p-5 shadow-sm shadow-emerald-950/5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-slate-500">{getTimeGreeting()}</p>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#0b1f16]">
                Where are you headed?
              </h1>
            </div>

            {import.meta.env.DEV && (
              <button
                type="button"
                onClick={() => setShowDevTools((prev) => !prev)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  devSimMode !== 'real'
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-emerald-950/10 bg-[#f6faf7] text-slate-500 hover:text-[#0b1f16]'
                }`}
                title="Simulate GPS distance/errors in local development"
              >
                <FlaskConical className="h-3 w-3" />
                {devSimMode === 'real' ? 'Dev GPS' : `Sim: ${devSimMode}`}
              </button>
            )}
          </div>

          {import.meta.env.DEV && showDevTools && (
            <div className="mb-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-2.5">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                Dev GPS Test Mode (stripped in production build)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DEV_GPS_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setDevSimMode(mode.id)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      devSimMode === mode.id
                        ? 'bg-emerald-600 text-white'
                        : 'border border-amber-200 bg-white text-slate-700 hover:bg-amber-100/60'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleFindGroupSubmit} className="space-y-3">
            {/* Searchable Pickup & Destination */}
            <div className="relative space-y-2.5">
              <LocationPicker
                label="Pickup"
                placeholder="Search pickup location"
                value={pickupLocation}
                onChange={setPickupLocation}
                variant="pickup"
                partnerLocation={destination}
                showGpsQuickAction
                onGpsError={(msg) =>
                  showToast({ type: 'error', title: 'GPS unavailable', message: msg })
                }
              />

              <button
                type="button"
                onClick={handleSwapLocations}
                title="Swap pickup and destination"
                aria-label="Swap pickup and destination"
                className="absolute right-3 top-1/2 z-20 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-emerald-950/10 bg-white text-[#0b1f16] shadow-xs transition-colors hover:bg-emerald-50 hover:text-emerald-800"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
              </button>

              <LocationPicker
                label="Destination"
                placeholder="Search destination"
                value={destination}
                onChange={setDestination}
                variant="destination"
                partnerLocation={pickupLocation}
                onGpsError={(msg) =>
                  showToast({ type: 'error', title: 'GPS unavailable', message: msg })
                }
              />
            </div>

            {/* Compact Start Time (same-day) + Typeable Passengers */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0 rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] px-3 py-2 focus-within:border-emerald-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500/15">
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor="start-time-input"
                    className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500"
                  >
                    <Clock className="h-3 w-3 text-emerald-600" />
                    Start
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowWaitOptions((prev) => !prev)}
                    className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-200/70"
                    title="Adjust flexible wait time"
                  >
                    <SlidersHorizontal className="h-2.5 w-2.5" />
                    +{maxWaitingTime}m
                  </button>
                </div>
                <input
                  id="start-time-input"
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="mt-0.5 w-full bg-transparent text-sm font-semibold text-[#0b1f16] focus:outline-none"
                />
              </div>

              <div className="min-w-0 rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] px-2.5 py-2 focus-within:border-emerald-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500/15">
                <label
                  htmlFor="passengers-input"
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500"
                >
                  <Users className="h-3 w-3 text-emerald-600" />
                  Passengers
                </label>
                <div className="mt-0.5 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => setClampedPassengers(passengerCount - 1)}
                    disabled={passengerCount <= MIN_PASSENGERS}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-emerald-950/10 bg-white text-[#0b1f16] transition-colors hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-40"
                    aria-label="Decrease passengers"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    id="passengers-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={passengerInput}
                    onChange={handlePassengerInputChange}
                    onBlur={handlePassengerInputBlur}
                    aria-label="Passenger count"
                    className="min-w-0 flex-1 bg-transparent text-center text-sm font-bold text-[#0b1f16] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setClampedPassengers(passengerCount + 1)}
                    disabled={passengerCount >= MAX_PASSENGERS}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-emerald-950/10 bg-white text-[#0b1f16] transition-colors hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-40"
                    aria-label="Increase passengers"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {showWaitOptions && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-950/10 bg-[#f6faf7] px-3 py-2">
                <span className="text-[11px] font-semibold text-slate-600">Wait window</span>
                <div className="flex items-center gap-1.5">
                  {WAIT_OPTIONS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => {
                        setMaxWaitingTime(mins);
                        setShowWaitOptions(false);
                      }}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        maxWaitingTime === mins
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-800'
                      }`}
                    >
                      +{mins}m
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className=' text-gray-500 text-xs'>NOTE: Wait time is your comfortamble time to wait for others from your start</p>

            <Button
              type="submit"
              loading={submitting || checkingLocation}
              size="lg"
              className="w-full"
            >
              <Search className="h-4 w-4" />
              {checkingLocation ? 'Checking pickup distance...' : 'Find a ride share'}
            </Button>
          </form>
        </Card>
      )}

      {!activeRequest &&
        hasValidCoordinates(pickupLocation) &&
        hasValidCoordinates(destination) && (
          <Card className="p-3">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="truncate text-xs font-bold text-[#0b1f16]">
                Route Preview · {pickupLocation.address} → {destination.address}
              </p>
            </div>
            <LiveJourneyMap
              pickupLocation={pickupLocation}
              destination={destination}
              journeyStatus="READY"
              heightClass="h-44 sm:h-52"
            />
          </Card>
        )}

      {/* Nearby Public Groups */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0b1f16]">Riders going your way</h2>
            <p className="text-xs text-slate-500">
              {isVerified
                ? 'Open groups forming today'
                : 'Names stay private until you join'}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={loadAvailableGroups} loading={loadingGroups}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        {loadingGroups ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[1, 2].map((n) => (
              <Card key={n} className="h-32 animate-pulse rounded-3xl bg-emerald-950/5" />
            ))}
          </div>
        ) : availableGroups.length === 0 ? (
          <EmptyState
            icon={<Compass className="h-6 w-6" />}
            title="No forming groups yet"
            description="Search your route above to find compatible riders or start the first group."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {availableGroups.map((group) => (
              <GroupCard
                key={group.id}
                group={group}
                actionLabel={activeGroup ? 'In a group' : 'Join'}
                actionDisabled={Boolean(activeGroup) || checkingLocation}
                actionLoading={joiningGroupId === group.id}
                onAction={handleJoinPublicGroup}
              />
            ))}
          </div>
        )}
      </section>

      <PickupProximityModal
        open={Boolean(proximityModalState)}
        checkState={proximityModalState}
        pickupAddress={proximityModalState?.pickupAddress}
        expectedDepartureIso={proximityModalState?.expectedDepartureIso}
        actionLabel={proximityModalState?.actionLabel}
        busy={submitting || checkingLocation}
        onClose={closeProximityModal}
        onRetryGps={handleProximityRetry}
        onUseCurrentGps={handleProximityUseGps}
        onProceedWithNote={handleProximityProceed}
      />
    </div>
  );
}
