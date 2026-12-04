import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  PlusCircle,
  RefreshCw,
  Search,
  Split,
  Users,
  X,
} from 'lucide-react';
import { connectionApi, groupApi, matchingApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { GroupCard } from '../../components/groups/GroupCard';
import { Badge, Button, Card, EmptyState } from '../../components/ui/Primitives';
import { formatDistance, formatTime } from '../../utils/formatters';

function getId(val) {
  if (!val) return '';
  return String(val._id || val.id || val);
}

export function MatchingResultsView({
  activeRequest,
  activeGroup,
  onRequestChanged,
  onNavigate,
}) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [matches, setMatches] = useState(null);
  const [busyKey, setBusyKey] = useState(null);

  const loadMatches = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const data = await matchingApi.getSuggestions();
        setMatches(data);
      } catch (error) {
        setMatches(null);
        if (!silent && error.code !== 'NO_SEARCHING_REQUEST') {
          showToast({ type: 'error', title: 'Could not load matches', message: error.message });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (activeGroup?._id) {
      onNavigate('group');
    }
  }, [activeGroup?._id, onNavigate]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches, activeRequest?._id]);

  // Light background refresh while searching so incoming peer requests show up automatically
  useEffect(() => {
    if (!activeRequest?._id || activeGroup?._id) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadMatches({ silent: true });
      }
    }, 6000);
    return () => clearInterval(timer);
  }, [activeRequest?._id, activeGroup?._id, loadMatches]);

  const pendingByGroupId = useMemo(() => {
    const map = new Map();
    for (const conn of matches?.pendingConnections || []) {
      const gId = getId(conn.travelGroupId);
      if (gId) map.set(gId, conn);
    }
    return map;
  }, [matches]);

  const pendingByRequestId = useMemo(() => {
    const map = new Map();
    const myReqId = String(matches?.requestId || activeRequest?._id || '');
    for (const conn of matches?.pendingConnections || []) {
      if (conn.connectionType !== 'REQUEST_TO_REQUEST') continue;
      const reqId = getId(conn.travelRequestId);
      const targetId = getId(conn.targetRequestId);
      const otherReqId = reqId === myReqId ? targetId : reqId;
      if (otherReqId) map.set(otherReqId, conn);
    }
    return map;
  }, [matches, activeRequest?._id]);

  const handleRequestJoinGroup = async (group) => {
    setBusyKey(`group:${group.groupId}`);
    try {
      await connectionApi.create({
        travelGroupId: group.groupId,
        travelRequestId: matches.requestId,
      });
      showToast({
        type: 'success',
        title: 'Request sent',
        message: 'Waiting for the group to accept.',
      });
      await loadMatches();
    } catch (error) {
      showToast({ type: 'error', title: 'Request failed', message: error.message });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConnectPeer = async (peer) => {
    setBusyKey(`peer:${peer.requestId}`);
    try {
      await connectionApi.create({
        targetRequestId: peer.requestId,
        travelRequestId: matches.requestId,
      });
      showToast({
        type: 'success',
        title: 'Connection sent',
        message: 'If they accept, a new group will form automatically.',
      });
      await loadMatches();
    } catch (error) {
      showToast({ type: 'error', title: 'Connection failed', message: error.message });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateGroupInstead = async () => {
    setBusyKey('create-group');
    try {
      await groupApi.create({ travelRequestId: activeRequest?._id || matches?.requestId });
      showToast({
        type: 'success',
        title: 'Group created',
        message: 'Other travelers can now discover and join your group.',
      });
      await onRequestChanged();
      onNavigate('group');
    } catch (error) {
      showToast({ type: 'error', title: 'Could not create group', message: error.message });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConnectionDecision = async (connId, action) => {
    setBusyKey(`conn:${connId}`);
    try {
      const res =
        action === 'accept'
          ? await connectionApi.accept(connId)
          : action === 'decline'
            ? await connectionApi.decline(connId)
            : await connectionApi.cancel(connId);

      if (res?.merged) {
        showToast({ type: 'success', title: 'Connected!', message: 'Opening My Group.' });
        await onRequestChanged();
        onNavigate('group');
        return;
      }

      showToast({
        type: 'info',
        title:
          action === 'accept'
            ? 'Accepted — waiting for other side'
            : action === 'decline'
              ? 'Request declined'
              : 'Request cancelled',
      });
      await loadMatches();
    } catch (error) {
      showToast({ type: 'error', title: 'Action failed', message: error.message });
    } finally {
      setBusyKey(null);
    }
  };

  const compatibleGroups = matches?.compatibleGroups || [];
  const compatibleRequests = matches?.compatibleRequests || [];
  const pendingConnections = matches?.pendingConnections || [];
  const splitSuggestions = matches?.splitSuggestions || [];

  const statusTone =
    pendingConnections.length > 0
      ? { label: 'Match found · Pending', tone: 'green' }
      : compatibleGroups.length > 0 || compatibleRequests.length > 0
        ? { label: 'Searching · Matches found', tone: 'green' }
        : { label: 'No matches yet', tone: 'slate' };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="shrink-0 rounded-xl p-2 text-slate-600 hover:bg-emerald-50 hover:text-[#0b1f16]"
            aria-label="Back to Home"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-extrabold text-[#0b1f16]">Matching Results</h1>
            {activeRequest && (
              <p className="break-words text-xs text-slate-500">
                {activeRequest.pickupLocation?.address} → {activeRequest.destination?.address}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge tone={statusTone.tone}>{statusTone.label}</Badge>
          <Button variant="ghost" size="sm" onClick={() => loadMatches()} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="h-28 animate-pulse bg-emerald-950/5" />
          ))}
        </div>
      ) : !matches ? (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="No active search right now"
          description="Create a travel request on Home to see compatible groups and travelers."
          action={<Button onClick={() => onNavigate('home')}>Go to Home</Button>}
        />
      ) : (
        <>
          {/* Pending Connections (incoming invites & outgoing requests) */}
          {pendingConnections.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-[#0b1f16]">Match Updates</h2>
              {pendingConnections.map((conn) => {
                const isInitiator = getId(conn.requesterId) === user?.id;
                const mySideAccepted = isInitiator
                  ? Boolean(conn.requesterAccepted)
                  : Boolean(conn.groupAccepted);
                const needsMyAccept = !mySideAccepted;

                const isPeer = conn.connectionType === 'REQUEST_TO_REQUEST';
                const isSuggestion = conn.direction === 'MATCH_SUGGESTION';
                const peerRoute = isInitiator ? conn.targetRequestId : conn.travelRequestId;
                const groupObj = conn.travelGroupId;
                const routeObj = isPeer ? peerRoute : groupObj;
                const peerName = !isInitiator && conn.requesterId?.name ? conn.requesterId.name : null;

                return (
                  <Card key={conn._id} className="border-emerald-200 bg-white p-5 shadow-sm">
                    <Badge tone="green">
                      {isSuggestion && needsMyAccept
                        ? 'Suggested match'
                        : needsMyAccept
                          ? 'Match found'
                          : 'Request pending'}
                    </Badge>

                    <h3 className="mt-3 text-lg font-extrabold text-[#0b1f16]">
                      {needsMyAccept
                        ? isSuggestion
                          ? 'Compatible group found for your route'
                          : peerName
                            ? `${peerName} wants to share this ride`
                            : 'A seat is held for you'
                        : routeObj?.destination?.address || 'Compatible group'}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {needsMyAccept
                        ? 'Accept to form/join the group. You can leave anytime.'
                        : 'Waiting for the other rider or group to accept.'}
                    </p>

                    {routeObj?.expectedDeparture && (
                      <p className="mt-2 break-words text-xs font-medium text-slate-500">
                        {routeObj.pickupLocation?.address ? `${routeObj.pickupLocation.address} → ` : ''}
                        {routeObj.destination?.address || ''} · Start {formatTime(routeObj.expectedDeparture)}
                        {isPeer && routeObj.passengerCount
                          ? ` · ${routeObj.passengerCount} ${routeObj.passengerCount === 1 ? 'seat' : 'seats'}`
                          : ''}
                      </p>
                    )}

                    {(routeObj?.pickupNote || conn.travelRequestId?.pickupNote) && (
                      <p className="mt-1.5 rounded-xl bg-[#f2f7f4] px-2.5 py-1.5 text-xs font-medium text-emerald-900">
                        Note: “{routeObj?.pickupNote || conn.travelRequestId?.pickupNote}”
                      </p>
                    )}

                    <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      All riders are phone-verified
                    </p>

                    <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                      {needsMyAccept ? (
                        <>
                          <Button
                            size="lg"
                            className="w-full sm:flex-1"
                            loading={busyKey === `conn:${conn._id}`}
                            onClick={() => handleConnectionDecision(conn._id, 'accept')}
                          >
                            <Check className="h-4 w-4" />
                            Accept seat
                          </Button>
                          <button
                            type="button"
                            disabled={busyKey === `conn:${conn._id}`}
                            onClick={() => handleConnectionDecision(conn._id, 'decline')}
                            className="h-10 px-4 text-sm font-semibold text-emerald-700 hover:text-emerald-900 disabled:opacity-50"
                          >
                            Not now
                          </button>
                        </>
                      ) : isInitiator ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={busyKey === `conn:${conn._id}`}
                          onClick={() => handleConnectionDecision(conn._id, 'cancel')}
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel request
                        </Button>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
            </section>
          )}

          {/* Split Suggestions Banner */}
          {splitSuggestions.length > 0 && (
            <Card className="border-emerald-200 bg-emerald-50/60">
              <div className="flex items-start gap-3">
                <Split className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <h3 className="text-sm font-bold text-[#0b1f16]">
                    High demand — split suggested
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Compatible travelers exceed single-vehicle capacity. Suggested split into{' '}
                    {splitSuggestions.length} groups:{' '}
                    {splitSuggestions
                      .map((s) => `Group ${s.suggestedGroupNumber} (${s.totalPassengers} seats)`)
                      .join(', ')}
                    .
                  </p>
                </div>
              </div>
            </Card>
          )}

          {/* Compatible Groups */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0b1f16]">
                Compatible Groups ({compatibleGroups.length})
              </h2>
              <Button
                size="sm"
                variant="outline"
                loading={busyKey === 'create-group'}
                onClick={handleCreateGroupInstead}
              >
                <PlusCircle className="h-3.5 w-3.5" />
                Create my own group
              </Button>
            </div>

            {compatibleGroups.length === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="No matching groups found yet"
                description="You can wait for compatible travelers below, accept incoming requests, or start your own group."
                action={
                  <Button
                    variant="primary"
                    loading={busyKey === 'create-group'}
                    onClick={handleCreateGroupInstead}
                  >
                    <PlusCircle className="h-4 w-4" />
                    Create a group now
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {compatibleGroups.map((group) => {
                  const existingConn = pendingByGroupId.get(group.groupId);
                  const needsAcceptSuggestion =
                    Boolean(existingConn) && !existingConn.requesterAccepted;
                  return (
                    <GroupCard
                      key={group.groupId}
                      group={group}
                      actionLabel={
                        needsAcceptSuggestion
                          ? 'Accept match'
                          : existingConn
                            ? 'Pending'
                            : 'Join'
                      }
                      actionDisabled={Boolean(existingConn) && !needsAcceptSuggestion}
                      actionLoading={
                        busyKey === `group:${group.groupId}` ||
                        (existingConn && busyKey === `conn:${existingConn._id}`)
                      }
                      onAction={() =>
                        needsAcceptSuggestion
                          ? handleConnectionDecision(existingConn._id, 'accept')
                          : handleRequestJoinGroup(group)
                      }
                    />
                  );
                })}
              </div>
            )}
          </section>

          {/* Compatible Solo Travelers */}
          {compatibleRequests.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-[#0b1f16]">
                Compatible Travelers ({compatibleRequests.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {compatibleRequests.map((peer) => {
                  const existingConn = pendingByRequestId.get(peer.requestId);
                  const isIncomingNeedAccept =
                    existingConn &&
                    getId(existingConn.requesterId) !== user?.id &&
                    !existingConn.groupAccepted;

                  return (
                    <Card key={peer.requestId}>
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap gap-1.5">
                            <Badge tone="green">{peer.compatibilityScore}% match</Badge>
                            <Badge tone="slate">{formatDistance(peer.pickupDistanceMeters)}</Badge>
                          </div>
                          <h3 className="mt-2 break-words text-sm font-bold text-[#0b1f16]">
                            {peer.destination?.address}
                          </h3>
                          <p className="break-words text-xs text-slate-500">
                            From {peer.pickupLocation?.address}
                          </p>
                          {peer.pickupNote && (
                            <p className="mt-1.5 rounded-xl bg-[#f2f7f4] px-2.5 py-1 text-[11px] font-medium text-emerald-900">
                              “{peer.pickupNote}”
                            </p>
                          )}
                        </div>
                        <Badge tone="slate" className="shrink-0">
                          {peer.passengerCount} {peer.passengerCount === 1 ? 'seat' : 'seats'}
                        </Badge>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                        <span className="flex items-center gap-1 text-xs text-slate-500">
                          <Clock className="h-3.5 w-3.5 text-emerald-600" />
                          Start {formatTime(peer.expectedDeparture)}
                        </span>
                        {isIncomingNeedAccept ? (
                          <Button
                            size="sm"
                            loading={busyKey === `conn:${existingConn._id}`}
                            onClick={() => handleConnectionDecision(existingConn._id, 'accept')}
                          >
                            Accept match
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={Boolean(existingConn)}
                            loading={busyKey === `peer:${peer.requestId}`}
                            onClick={() => handleConnectPeer(peer)}
                          >
                            {existingConn ? 'Pending' : 'Connect'}
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
