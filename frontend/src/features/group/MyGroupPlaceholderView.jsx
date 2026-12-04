import { useCallback, useEffect, useState } from 'react';
import { Check, Lock, LogOut, MessageSquare, Navigation, RotateCcw, Search, Users, X } from 'lucide-react';
import { connectionApi, groupApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Button, Card, EmptyState } from '../../components/ui/Primitives';
import { formatTime } from '../../utils/formatters';

function getId(val) {
  if (!val) return '';
  return String(val._id || val.id || val);
}

export function MyGroupPlaceholderView({
  activeGroup,
  activeRequest,
  onGroupChanged,
  onNavigate,
}) {
  const { user, isVerified, openAuthModal } = useAuth();
  const { showToast } = useToast();

  const [connections, setConnections] = useState([]);
  const [busy, setBusy] = useState(false);

  const loadPendingConnections = useCallback(async () => {
    if (!isVerified) {
      setConnections([]);
      return;
    }
    try {
      const data = await connectionApi.list('PENDING');
      setConnections(data.connections || []);
    } catch {
      setConnections([]);
    }
  }, [isVerified]);

  useEffect(() => {
    loadPendingConnections();
  }, [loadPendingConnections, activeGroup?._id, activeRequest?._id]);

  // Keep pending requests fresh while on My Group tab
  useEffect(() => {
    if (!isVerified) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadPendingConnections();
      }
    }, 6000);
    return () => clearInterval(timer);
  }, [isVerified, loadPendingConnections]);

  const handleDecision = async (connId, decision) => {
    setBusy(true);
    try {
      if (decision === 'accept') {
        const res = await connectionApi.accept(connId);
        showToast({
          type: 'success',
          title: res?.merged ? 'Group formed!' : 'Connection accepted',
          message: res?.merged ? 'You are now in an active group.' : 'Waiting for other side.',
        });
      } else if (decision === 'decline') {
        await connectionApi.decline(connId);
        showToast({ type: 'info', title: 'Connection declined' });
      } else {
        await connectionApi.cancel(connId);
        showToast({ type: 'info', title: 'Request cancelled' });
      }
      await Promise.all([onGroupChanged(), loadPendingConnections()]);
    } catch (error) {
      showToast({ type: 'error', title: 'Action failed', message: error.message });
    } finally {
      setBusy(false);
    }
  };

  if (!isVerified) {
    return (
      <EmptyState
        icon={<Users className="h-6 w-6" />}
        title="Verify your phone to view My Group"
        description="Guests can browse available groups on Home. Verify via OTP to join a group and coordinate."
        action={
          <Button
            onClick={() =>
              openAuthModal({
                reason: 'Verify your phone number to access your group and chat.',
              })
            }
          >
            Verify Phone Number
          </Button>
        }
      />
    );
  }

  const renderConnectionsCard = () => {
    if (connections.length === 0) return null;

    return (
      <Card className="border-emerald-200 bg-emerald-50/50">
        <h2 className="mb-2.5 text-sm font-bold text-[#0b1f16]">
          Pending Requests ({connections.length})
        </h2>
        <div className="space-y-2">
          {connections.map((conn) => {
            const isInitiator = getId(conn.requesterId) === user?.id;
            let needsMyAccept = false;
            if (conn.connectionType === 'GROUP_TO_GROUP' && activeGroup?._id) {
              const isSource = getId(conn.sourceGroupId) === getId(activeGroup._id);
              needsMyAccept = isSource ? !conn.requesterAccepted : !conn.groupAccepted;
            } else {
              const isGroupSide =
                Boolean(activeGroup?._id) && getId(conn.travelGroupId) === getId(activeGroup._id);
              needsMyAccept = isGroupSide
                ? !conn.groupAccepted
                : isInitiator
                  ? !conn.requesterAccepted
                  : !conn.groupAccepted;
            }

            const isPeer = conn.connectionType === 'REQUEST_TO_REQUEST';
            const isSuggestion = conn.direction === 'MATCH_SUGGESTION';
            const routeSource = isPeer
              ? isInitiator
                ? conn.targetRequestId
                : conn.travelRequestId
              : isInitiator && conn.travelGroupId
                ? conn.travelGroupId
                : conn.travelRequestId || conn.travelGroupId;

            const routeText = `${routeSource?.pickupLocation?.address || ''} → ${
              routeSource?.destination?.address || 'Compatible ride'
            }`;

            const label =
              conn.connectionType === 'GROUP_TO_GROUP'
                ? 'Compatible group merge suggestion'
                : isSuggestion && isInitiator && !activeGroup
                  ? `Suggested open group · ${routeText}`
                  : isInitiator && !activeGroup
                    ? `Your join request · ${routeText}`
                    : `${conn.requesterId?.name || 'Traveler'} · ${routeText}`;

            return (
              <div
                key={conn._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200/70 bg-white p-3"
              >
                <div className="min-w-0 flex-1 text-xs">
                  <div className="mb-1 flex items-center gap-1.5">
                    <Badge tone={needsMyAccept ? 'green' : 'slate'}>
                      {isSuggestion && needsMyAccept
                        ? 'Suggested match'
                        : needsMyAccept
                          ? 'Action needed'
                          : 'Waiting for reply'}
                    </Badge>
                    {routeSource?.passengerCount && (
                      <span className="text-[11px] text-slate-500">
                        {routeSource.passengerCount}{' '}
                        {routeSource.passengerCount === 1 ? 'seat' : 'seats'}
                      </span>
                    )}
                  </div>
                  <p className="break-words font-bold text-[#0b1f16]">{label}</p>
                  {routeSource?.expectedDeparture && (
                    <p className="text-slate-500">
                      Start {formatTime(routeSource.expectedDeparture)}
                    </p>
                  )}
                  {(routeSource?.pickupNote || conn.travelRequestId?.pickupNote) && (
                    <p className="mt-1 rounded-xl bg-[#f2f7f4] px-2 py-1 text-[11px] font-medium text-emerald-900">
                      Note: “{routeSource?.pickupNote || conn.travelRequestId?.pickupNote}”
                    </p>
                  )}
                </div>

                <div className="flex gap-1.5">
                  {needsMyAccept ? (
                    <>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => handleDecision(conn._id, 'accept')}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => handleDecision(conn._id, 'decline')}
                      >
                        <X className="h-3.5 w-3.5" />
                        Decline
                      </Button>
                    </>
                  ) : isInitiator ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleDecision(conn._id, 'cancel')}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    );
  };

  if (!activeGroup) {
    if (connections.length > 0 || activeRequest?.status === 'SEARCHING') {
      return (
        <div className="space-y-4">
          {renderConnectionsCard()}

          {activeRequest?.status === 'SEARCHING' && (
            <Card className="p-5">
              <Badge tone="green">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                Searching · Not grouped yet
              </Badge>
              <h1 className="mt-3 break-words text-base font-extrabold text-[#0b1f16]">
                {activeRequest.pickupLocation?.address} → {activeRequest.destination?.address}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                Start {formatTime(activeRequest.expectedDeparture)} ·{' '}
                {activeRequest.passengerCount}{' '}
                {activeRequest.passengerCount === 1 ? 'passenger' : 'passengers'}
              </p>
              <p className="mt-2 text-xs text-slate-600">
                A group forms once both travelers accept, or you can open your own group from Matching Results.
              </p>
              <Button className="mt-4 w-full sm:w-auto" onClick={() => onNavigate('matching')}>
                <Search className="h-4 w-4" />
                View Matching Results
              </Button>
            </Card>
          )}
        </div>
      );
    }

    return (
      <EmptyState
        icon={<Users className="h-6 w-6" />}
        title="Not in a group yet"
        description="Search for compatible groups on Home or check Matching Results for pending requests."
        action={<Button onClick={() => onNavigate('home')}>Find a ride share</Button>}
      />
    );
  }

  const activeMembers = (activeGroup.members || []).filter((m) => m.status === 'ACTIVE');
  const totalPassengers = activeMembers.reduce((sum, m) => sum + (m.passengerCount || 1), 0);
  const openSlots = Math.max(0, (activeGroup.maxMembers || 4) - totalPassengers);
  const canStartJourney = activeGroup.status === 'READY' || activeGroup.status === 'ACTIVE';
  const canReopenMatching =
    activeGroup.status === 'READY' &&
    (!activeGroup.matchingWindowEndsAt ||
      new Date(activeGroup.matchingWindowEndsAt).getTime() > Date.now());

  const handleLeave = async () => {
    setBusy(true);
    try {
      await groupApi.leave(activeGroup._id, false);
      showToast({ type: 'info', title: 'Left the group' });
      await onGroupChanged();
      onNavigate('home');
    } catch (error) {
      showToast({ type: 'error', title: 'Could not leave group', message: error.message });
    } finally {
      setBusy(false);
    }
  };

  const handleReopenMatching = async (groupId = activeGroup._id) => {
    setBusy(true);
    try {
      await groupApi.reopenMatching(groupId);
      showToast({
        type: 'info',
        title: 'Matching reopened',
        message: 'Other riders can discover and join your group again.',
      });
      await Promise.all([onGroupChanged(), loadPendingConnections()]);
    } catch (error) {
      showToast({ type: 'error', title: 'Could not reopen matching', message: error.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCloseMatching = async () => {
    const targetGroupId = activeGroup._id;
    setBusy(true);
    try {
      await groupApi.closeMatching(targetGroupId);
      showToast({
        type: 'success',
        title: 'Matching closed',
        message: 'Group is ready for journey.',
        actionLabel: 'Undo',
        onAction: () => handleReopenMatching(targetGroupId),
        durationMs: 8000,
      });
      await onGroupChanged();
    } catch (error) {
      showToast({ type: 'error', title: 'Action failed', message: error.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone={activeGroup.status === 'ACTIVE' ? 'emerald' : 'green'}>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                activeGroup.status === 'ACTIVE' ? 'bg-white animate-pulse' : 'bg-emerald-600'
              }`}
            />
            {activeGroup.status}
          </Badge>
          <span className="text-xs font-semibold text-slate-500">
            {totalPassengers} of {activeGroup.maxMembers} seats
          </span>
        </div>

        <h1 className="mt-3 break-words text-lg font-extrabold text-[#0b1f16]">
          {activeGroup.pickupLocation?.address} → {activeGroup.destination?.address}
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Start {formatTime(activeGroup.expectedDeparture)}
        </p>

        {/* Visual seat circle bar */}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {activeMembers.map((member, index) => {
            const profile = member.userId || {};
            const initial = (profile.name || 'U')[0].toUpperCase();
            const isEven = index % 2 === 0;
            return (
              <div
                key={`pill-${String(profile._id || member.userId)}`}
                className="flex flex-col items-center gap-1"
              >
                <span
                  className={`flex h-11 w-11 items-center justify-center rounded-full text-sm font-bold text-white ${
                    isEven ? 'bg-emerald-600' : 'bg-[#0b1f16]'
                  }`}
                >
                  {initial}
                </span>
                <span className="max-w-[56px] truncate text-[11px] font-semibold text-[#0b1f16]">
                  {(profile.name || 'Rider').split(' ')[0]}
                </span>
              </div>
            );
          })}
          {Array.from({ length: Math.min(openSlots, 4) }).map((_, idx) => (
            <div key={`open-${idx}`} className="flex flex-col items-center gap-1">
              <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-dashed border-emerald-950/20 bg-[#f6faf7] text-[10px] font-medium text-slate-400" />
              <span className="text-[11px] text-slate-500">Open</span>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {activeGroup.status === 'FORMING' && (
            <Button size="sm" variant="outline" loading={busy} onClick={handleCloseMatching}>
              <Lock className="h-3.5 w-3.5" />
              Close matching
            </Button>
          )}
          {canReopenMatching && (
            <Button
              size="sm"
              variant="outline"
              loading={busy}
              onClick={() => handleReopenMatching(activeGroup._id)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reopen matching
            </Button>
          )}
          <Button
            size="sm"
            disabled={!canStartJourney}
            title={canStartJourney ? 'Start journey' : 'Close matching first when ready'}
          >
            <Navigation className="h-3.5 w-3.5" />
            {activeGroup.status === 'ACTIVE' ? 'Trip in progress' : 'Start Journey (Phase 2)'}
          </Button>
          {activeGroup.status !== 'ACTIVE' && (
            <Button size="sm" variant="danger" loading={busy} onClick={handleLeave}>
              <LogOut className="h-3.5 w-3.5" />
              Leave group
            </Button>
          )}
        </div>
      </Card>

      {/* Incoming Connection Requests */}
      {renderConnectionsCard()}

      {/* Members */}
      <Card>
        <h2 className="mb-3 text-sm font-bold text-[#0b1f16]">
          Riders ({activeMembers.length})
        </h2>
        <div className="divide-y divide-slate-100">
          {activeMembers.map((member, index) => {
            const profile = member.userId || {};
            const isEven = index % 2 === 0;
            return (
              <div
                key={String(profile._id || member.userId)}
                className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold text-white ${
                      isEven ? 'bg-emerald-600' : 'bg-[#0b1f16]'
                    }`}
                  >
                    {(profile.name || 'U')[0].toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#0b1f16]">
                      {profile.name || 'Verified traveler'}
                    </p>
                    <p className="text-[11px] font-semibold text-emerald-700">
                      Verified
                      {profile.affiliation ? ` · ${profile.affiliation}` : ''}
                    </p>
                  </div>
                </div>
                <Badge tone="slate">
                  {member.passengerCount || 1}{' '}
                  {(member.passengerCount || 1) === 1 ? 'seat' : 'seats'}
                </Badge>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Phase 2 Chat Placeholder */}
      <Card className="border-dashed border-emerald-200 bg-emerald-50/40 text-center">
        <MessageSquare className="mx-auto mb-2 h-5 w-5 text-emerald-600" />
        <h3 className="text-sm font-bold text-[#0b1f16]">Live Group Chat & Journey Tracking</h3>
        <p className="mt-1 text-xs text-slate-500">
          Ready to wire in Phase 2 (Socket.IO Chat + Live Location & Trip Controls).
        </p>
      </Card>
    </div>
  );
}
