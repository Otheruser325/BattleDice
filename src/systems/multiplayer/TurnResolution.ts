export type PendingTurnResolutionAction = 'same' | 'match-wide' | 'ignore' | 'deliver';

export interface TurnResolutionIdentity {
  requestId?: string;
  matchId?: string;
  status: string;
  phase?: string;
  result?: string;
}

export function classifyPendingTurnResolution(
  pendingRequestId: string,
  resolution: TurnResolutionIdentity,
  pendingMatchId?: string
): PendingTurnResolutionAction {
  if (pendingMatchId && resolution.matchId && resolution.matchId !== pendingMatchId) return 'ignore';
  if (resolution.requestId === pendingRequestId) return 'same';
  if (resolution.status === 'resolved') return 'match-wide';
  if (resolution.requestId) return 'ignore';
  if (resolution.status === 'rejected' || resolution.status === 'failed') return 'same';
  return 'deliver';
}
