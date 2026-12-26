import { describe, expect, it } from 'vitest'
import {
  buildQuotaHealthRows,
  humanizeResetCountdown,
  summarizeQuotaHealth,
  type QuotaSnapshotInput
} from './quotaHealth'

const NOW = 1_800_000_000_000

describe('humanizeResetCountdown', () => {
  it('formats minutes below an hour', () => {
    expect(humanizeResetCountdown(NOW + 5 * 60_000, NOW)).toBe('5m')
  })

  it('formats hours and minutes', () => {
    expect(humanizeResetCountdown(NOW + 125 * 60_000, NOW)).toBe('2h 5m')
  })

  it('formats days and hours', () => {
    expect(humanizeResetCountdown(NOW + 3 * 86_400_000 + 2 * 3_600_000, NOW)).toBe('3d 2h')
  })

  it('returns empty for already elapsed reset times', () => {
    expect(humanizeResetCountdown(NOW - 1, NOW)).toBe('')
  })
})

describe('buildQuotaHealthRows', () => {
  const base: QuotaSnapshotInput = {
    accountId: 'muse-1',
    accountName: 'Muse #1',
    platform: 'muse'
  }

  it('skips accounts without numeric quota data', () => {
    const rows = buildQuotaHealthRows([{ ...base, percentUsed: undefined }, base], NOW)
    expect(rows).toHaveLength(0)
  })

  it('classifies fresh, low and depleted rows', () => {
    const rows = buildQuotaHealthRows(
      [
        { ...base, accountId: 'a', percentUsed: 10 },
        { ...base, accountId: 'b', percentUsed: 50, accountName: 'B' },
        { ...base, accountId: 'c', percentUsed: 100, accountName: 'C' }
      ],
      NOW
    )
    const byId = Object.fromEntries(rows.map((r) => [r.accountId, r.status]))
    expect(byId.a).toBe('fresh')
    expect(byId.b).toBe('low')
    expect(byId.c).toBe('depleted')
  })

  it('marks stale accounts and clamps out-of-range percentages', () => {
    const rows = buildQuotaHealthRows(
      [{ ...base, percentUsed: 140, stale: true }],
      NOW
    )
    expect(rows[0].status).toBe('stale')
    expect(rows[0].percentUsed).toBe(100)
  })

  it('sorts most-exhausted accounts first and attaches countdown text', () => {
    const rows = buildQuotaHealthRows(
      [
        { ...base, accountId: 'ok', percentUsed: 5 },
        { ...base, accountId: 'nearly', percentUsed: 95, resetsAtMs: NOW + 125 * 60_000 }
      ],
      NOW
    )
    expect(rows.map((r) => r.accountId)).toEqual(['nearly', 'ok'])
    expect(rows[0].resetText).toBe('2h 5m')
  })
})

describe('summarizeQuotaHealth', () => {
  it('is empty without rows', () => {
    expect(summarizeQuotaHealth([])).toBe('')
  })

  it('shows an all-ok short form', () => {
    const rows = buildQuotaHealthRows(
      [
        { accountId: 'a', accountName: 'A', platform: 'muse', percentUsed: 10 },
        { accountId: 'b', accountName: 'B', platform: 'dot', percentUsed: 20 }
      ],
      NOW
    )
    expect(summarizeQuotaHealth(rows)).toBe('2/2 ok')
  })

  it('names the worst account with its reset countdown', () => {
    const rows = buildQuotaHealthRows(
      [
        { accountId: 'a', accountName: 'A', platform: 'muse', percentUsed: 10 },
        {
          accountId: 'b',
          accountName: 'Dot #2',
          platform: 'dot',
          percentUsed: 100,
          resetsAtMs: NOW + 125 * 60_000
        }
      ],
      NOW
    )
    expect(summarizeQuotaHealth(rows)).toBe('1/2 ok · Dot #2 depleted (resets 2h 5m)')
  })
})
