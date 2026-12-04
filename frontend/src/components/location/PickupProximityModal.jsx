import { useEffect, useState } from 'react';
import { AlertTriangle, Crosshair, MapPinOff, Navigation, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button, Modal } from '../ui/Primitives';
import { formatDefaultEtaNote, formatDistanceLabel } from '../../utils/pickupProximity';

export function PickupProximityModal({
  open,
  checkState,
  pickupAddress,
  expectedDepartureIso,
  actionLabel = 'Search anyway',
  busy = false,
  onClose,
  onRetryGps,
  onUseCurrentGps,
  onProceedWithNote,
}) {
  const defaultNote = formatDefaultEtaNote(expectedDepartureIso);
  const [noteInput, setNoteInput] = useState('');

  useEffect(() => {
    if (open) {
      setNoteInput('');
    }
  }, [open, checkState?.status]);

  if (!open || !checkState) return null;

  const { status, reason, distanceMeters, softWarnKm, hardBlockKm, userCoordinates, timeoutAttempts = 0 } =
    checkState;
  const distLabel = formatDistanceLabel(distanceMeters);
  const canUseGpsLocation = Array.isArray(userCoordinates) && userCoordinates.length === 2;
  const resolvedNote = noteInput.trim() || defaultNote;

  const titles = {
    SOFT_WARN: {
      title: `You’re ${distLabel} from pickup`,
      subtitle: `Warn threshold is ${softWarnKm} km based on your start time.`,
    },
    HARD_BLOCK: {
      title: 'Too far from pickup region',
      subtitle: `${distLabel} away from ${pickupAddress || 'selected pickup'} (max ${hardBlockKm} km for this start time).`,
    },
    GPS_BLOCKED: {
      title: reason === 'DENIED' ? 'Location permission required' : 'Turn on GPS / Location',
      subtitle: 'We need your live location to verify pickup distance before searching.',
    },
    GPS_TIMEOUT: {
      title: timeoutAttempts >= 2 ? 'GPS signal still timed out' : 'Could not lock GPS signal',
      subtitle:
        timeoutAttempts >= 2
          ? 'You can retry or include an ETA message for riders.'
          : 'Make sure GPS signal is available and try once more.',
    },
  };

  const header = titles[status] || { title: 'Location check', subtitle: '' };

  return (
    <Modal open={open} onClose={onClose} title={header.title} subtitle={header.subtitle}>
      {status === 'SOFT_WARN' && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p>
              Share a quick note so co-riders near <strong>{pickupAddress || 'pickup'}</strong>{' '}
              know you’re heading there.
            </p>
          </div>

          <div>
            <label
              htmlFor="pickup-eta-note"
              className="mb-1.5 block text-xs font-semibold text-[#0b1f16]"
            >
              Message to other riders <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea
              id="pickup-eta-note"
              rows={2}
              maxLength={200}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder={defaultNote}
              className="w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] px-3.5 py-2.5 text-sm text-[#0b1f16] placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              If left blank, sends: <strong className="text-[#0b1f16]">“{defaultNote}”</strong>
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              loading={busy}
              onClick={() => onProceedWithNote(resolvedNote)}
              className="w-full"
            >
              <Navigation className="h-4 w-4" />
              {actionLabel}
            </Button>

            {canUseGpsLocation && (
              <Button
                size="md"
                variant="secondary"
                disabled={busy}
                onClick={() => onUseCurrentGps(userCoordinates)}
                className="w-full"
              >
                <Crosshair className="h-4 w-4" />
                Switch pickup to my current GPS
              </Button>
            )}
          </div>
        </div>
      )}

      {status === 'HARD_BLOCK' && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#f8c6c6] bg-[#fde8e8] p-3.5 text-xs text-[#991b1b]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]" />
            <div className="space-y-1">
              <p className="font-bold">Outside reachable pickup range</p>
              <p>
                You are <strong>{distLabel}</strong> away from{' '}
                <strong>{pickupAddress || 'this pickup'}</strong>, which exceeds the{' '}
                <strong>{hardBlockKm} km</strong> limit for your start time. Choose a closer
                pickup location to continue.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {canUseGpsLocation && (
              <Button
                size="lg"
                onClick={() => onUseCurrentGps(userCoordinates)}
                className="w-full"
              >
                <Crosshair className="h-4 w-4" />
                Use my current GPS as pickup
              </Button>
            )}
            <Button size="md" variant="outline" onClick={onClose} className="w-full">
              Change pickup
            </Button>
          </div>
        </div>
      )}

      {status === 'GPS_BLOCKED' && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#f8c6c6] bg-[#fde8e8] p-3.5 text-xs text-[#991b1b]">
            <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]" />
            <div className="space-y-1.5">
              <p className="font-bold">
                {reason === 'DENIED'
                  ? 'Location access was denied'
                  : 'Device GPS / Location is turned off'}
              </p>
              <p>
                {reason === 'DENIED'
                  ? 'Open your browser site settings (tap the lock/settings icon next to the URL), set Location to Allow, and verify device GPS is on.'
                  : 'Turn on Location / GPS in your phone or computer settings so we can confirm you are near the pickup region.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Button size="lg" loading={busy} onClick={onRetryGps} className="w-full">
              <RefreshCw className="h-4 w-4" />
              Try again
            </Button>
            <Button size="md" variant="ghost" onClick={onClose} className="w-full">
              Cancel
            </Button>
          </div>
        </div>
      )}

      {status === 'GPS_TIMEOUT' && (
        <div className="space-y-4">
          {timeoutAttempts < 2 ? (
            <>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950">
                Location lookup timed out before getting a fix. Tap <strong>Try again</strong> while
                GPS/Wi-Fi is active.
              </div>
              <div className="flex flex-col gap-2">
                <Button size="lg" loading={busy} onClick={onRetryGps} className="w-full">
                  <RefreshCw className="h-4 w-4" />
                  Try again
                </Button>
                <Button size="md" variant="ghost" onClick={onClose} className="w-full">
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
                GPS timed out again (permission is granted). Add an optional ETA note below to
                continue, or try locking GPS again.
              </div>

              <div>
                <label
                  htmlFor="timeout-eta-note"
                  className="mb-1.5 block text-xs font-semibold text-[#0b1f16]"
                >
                  Message to other riders{' '}
                  <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="timeout-eta-note"
                  rows={2}
                  maxLength={200}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={defaultNote}
                  className="w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] px-3.5 py-2.5 text-sm text-[#0b1f16] placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  If left blank, sends: <strong className="text-[#0b1f16]">“{defaultNote}”</strong>
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <Button
                  size="lg"
                  loading={busy}
                  onClick={() => onProceedWithNote(resolvedNote)}
                  className="w-full"
                >
                  Continue with message
                </Button>
                <Button size="md" variant="outline" loading={busy} onClick={onRetryGps} className="w-full">
                  <RefreshCw className="h-4 w-4" />
                  Try GPS again
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

