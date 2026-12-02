import { Badge, Button, Card } from '../ui/Primitives';
import { formatDistance, formatTime } from '../../utils/formatters';

export function GroupCard({
  group,
  actionLabel = 'Join',
  actionDisabled = false,
  actionLoading = false,
  onAction,
  statusBadge,
}) {
  const pickupDist = formatDistance(group.pickupDistanceMeters);
  const destDist = formatDistance(group.destinationDistanceMeters);
  const maxSeats = Math.max(1, Number(group.maxMembers) || 4);
  const occupied = Math.max(0, Math.min(maxSeats, Number(group.occupiedSeats) || 0));
  const dotCount = Math.min(maxSeats, 8);

  return (
    <Card className="rounded-3xl border-emerald-950/10 p-4 transition-shadow hover:shadow-md">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {(typeof group.compatibilityScore === 'number' || statusBadge || pickupDist || destDist) && (
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              {typeof group.compatibilityScore === 'number' && (
                <Badge tone="green">{group.compatibilityScore}% match</Badge>
              )}
              {statusBadge}
              {pickupDist && <Badge tone="slate">Pickup: {pickupDist}</Badge>}
              {destDist && <Badge tone="slate">Drop: {destDist}</Badge>}
            </div>
          )}

          <h3 className="break-words text-sm font-bold leading-snug text-[#0b1f16]">
            {group.pickupLocation?.address || 'Pickup area'} → {group.destination?.address || 'Destination'}
          </h3>

          <p className="mt-1 text-xs font-medium text-slate-500">
            Start {formatTime(group.expectedDeparture)}
          </p>

          {/* Visual seat dots */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1" aria-hidden="true">
              {Array.from({ length: dotCount }).map((_, idx) => (
                <span
                  key={idx}
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    idx < occupied
                      ? 'bg-emerald-600'
                      : 'border-[1.5px] border-emerald-500 bg-white'
                  }`}
                />
              ))}
            </div>
            <span className="text-xs font-medium text-slate-500">
              {occupied} of {maxSeats} seats
            </span>
          </div>
        </div>

        {onAction && (
          <Button
            size="sm"
            variant="secondary"
            disabled={actionDisabled}
            loading={actionLoading}
            onClick={() => onAction(group)}
            className="shrink-0 rounded-2xl px-4"
          >
            {actionLabel}
          </Button>
        )}
      </div>
    </Card>
  );
}
