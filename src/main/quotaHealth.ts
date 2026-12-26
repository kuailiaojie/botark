// Quota health aggregation across platform accounts.
//
// Pattern borrowed from Diehao (叠号, multi-agent-account-manager):
// every logged-in account exposes a small, normalized quota snapshot —
// percent used, a short label, and a reset countdown — so the UI can rank
// "which account is closest to running dry" without per-platform logic.
// The presentation is deliberately compact (percent + humanized reset time),
// the way Diehao renders account rows with a 2-second hover expansion.

export interface QuotaSnapshotInput {
  /** Stable account identity (platform + account id). */
  accountId: string
  /** Human-readable account name, as shown in the sidebar. */
  accountName: string
  /** Platform adapter id, e.g. 'muse', 'dot', 'hark'. */
  platform: string
  /** Percent of quota used, 0..100. Omit when the platform reports none. */
  percentUsed?: number
  /** Absolute timestamp (ms since epoch) when the quota window resets. */
  resetsAtMs?: number
  /** Extra platform label such as plan name or quota caption. */
  label?: string
  /** Whether the latest quota refresh succeeded. */
  stale?: boolean
}

export type QuotaHealthStatus = 'fresh' | 'low' | 'depleted' | 'stale'

export interface QuotaHealthRow {
  accountId: string
  accountName: string
  platform: string
  percentUsed: number
  status: QuotaHealthStatus
  /** Humanized reset countdown, e.g. "2h 5m", or '' when unknown. */
  resetText: string
  label: string
  /** Sort key: lowest remaining quota first. */
  remaining: number
}

/** Thresholds borrowed from Diehao's compact quota row: it stays calm below 50%, warns below 80%, and flags exhausted accounts. */
const LOW_THRESHOLD = 50
const DEPLETED_THRESHOLD = 100

export function humanizeResetCountdown(resetsAtMs: number, nowMs: number): string {
  const deltaMs = resetsAtMs - nowMs
  if (deltaMs <= 0) return ''
  const totalMin = Math.floor(deltaMs / 60_000)
  const days = Math.floor(totalMin / 1_440)
  if (days >= 1) return `${days}d ${Math.floor((totalMin % 1_440) / 60)}h`
  const hours = Math.floor(totalMin / 60)
  if (hours >= 1) return `${hours}h ${totalMin % 60}m`
  return `${totalMin}m`
}

export function buildQuotaHealthRows(
  snapshots: QuotaSnapshotInput[],
  nowMs: number = Date.now()
): QuotaHealthRow[] {
  const rows: QuotaHealthRow[] = []
  for (const snap of snapshots) {
    if (typeof snap.percentUsed !== 'number' || !Number.isFinite(snap.percentUsed)) continue
    const percentUsed = Math.min(100, Math.max(0, Math.round(snap.percentUsed)))
    const status: QuotaHealthStatus = snap.stale
      ? 'stale'
      : percentUsed >= DEPLETED_THRESHOLD
        ? 'depleted'
        : percentUsed >= LOW_THRESHOLD
          ? 'low'
          : 'fresh'
    rows.push({
      accountId: snap.accountId,
      accountName: snap.accountName,
      platform: snap.platform,
      percentUsed,
      status,
      resetText:
        typeof snap.resetsAtMs === 'number' && Number.isFinite(snap.resetsAtMs)
          ? humanizeResetCountdown(snap.resetsAtMs, nowMs)
          : '',
      label: snap.label ?? '',
      remaining: 100 - percentUsed
    })
  }
  // Most exhausted account first, then stale rows before fresh ones at equal quota.
  return rows.sort((a, b) => a.remaining - b.remaining || a.status.localeCompare(b.status))
}

/** One-line tray/workspace summary in Diehao's tooltip style: "3/5 ok · Dot #2 depleted (resets 2h 5m)". */
export function summarizeQuotaHealth(rows: QuotaHealthRow[]): string {
  if (rows.length === 0) return ''
  const worst = rows[0]
  const healthy = rows.filter((r) => r.status === 'fresh').length
  if (worst.status === 'fresh' && healthy === rows.length) {
    return `${healthy}/${rows.length} ok`
  }
  const worstBit = worst.resetText
    ? `${worst.accountName} ${worst.status} (resets ${worst.resetText})`
    : `${worst.accountName} ${worst.status}`
  return `${healthy}/${rows.length} ok · ${worstBit}`
}
