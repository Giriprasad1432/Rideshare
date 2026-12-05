import { AlertTriangle, CheckCircle2, MapPinOff } from 'lucide-react';
import { Badge, Button, Modal } from '../ui/Primitives';

function formatMeters(distanceMeters) {
  if (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters)) {
    return null;
  }
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} m`;
  }
  return `${(distanceMeters / 1000).toFixed(1)} km`;
}

function StatusRow({ name, status, distanceMeters, isOrganizer = false }) {
  const distText = formatMeters(distanceMeters);

  let badgeTone = 'amber';
  let badgeText = 'Location unavailable';
  let Icon = MapPinOff;

  if (status === 'WITHIN_GEOFENCE') {
    badgeTone = 'green';
    badgeText = distText ? `Within 1 km (${distText})` : 'Within 1 km';
    Icon = CheckCircle2;
  } else if (status === 'OUTSIDE_GEOFENCE') {
    badgeTone = 'amber';
    badgeText = distText ? `Outside 1 km (${distText})` : 'Outside 1 km';
    Icon = AlertTriangle;
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-950/10 bg-[#f6faf7] px-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-[#0b1f16]">
          {name}
          {isOrganizer ? ' (You · Organizer)' : ''}
        </p>
      </div>
      <Badge tone={badgeTone} className="shrink-0">
        <Icon className="h-3.5 w-3.5" />
        {badgeText}
      </Badge>
    </div>
  );
}

/**
 * Location warning & manual fallback confirmation modal shown to the organizer
 * when organizer GPS or one or more passengers cannot be verified within 1 km.
 */
export function StartJourneyModal({
  open,
  onClose,
  checkResult,
  loading = false,
  onConfirmStart,
}) {
  if (!open || !checkResult) return null;

  const { organizerCheck, passengerChecks = [] } = checkResult;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Confirm journey start"
      subtitle="Some riders could not be verified near the pickup point."
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
          Make sure everyone has coordinated their pickup before starting.
          {!organizerCheck?.verified && (
            <span className="mt-1 block font-bold">
              Your organizer GPS is unverified — confirming starts the journey with manual pickup verification.
            </span>
          )}
        </div>

        <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
          {organizerCheck && (
            <StatusRow
              name="Organizer"
              status={organizerCheck.status}
              distanceMeters={organizerCheck.distanceMeters}
              isOrganizer
            />
          )}
          {passengerChecks.map((p) => (
            <StatusRow
              key={p.userId}
              name={p.name || 'Rider'}
              status={p.status}
              distanceMeters={p.distanceMeters}
            />
          ))}
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" onClick={onConfirmStart} loading={loading}>
            Start anyway
          </Button>
        </div>
      </div>
    </Modal>
  );
}

