import { describe, expect, it } from 'vitest'
import {
  NOTIFICATION_BODY_MAX,
  NOTIFICATION_TITLE_MAX,
  createBoundedKeySet,
  defaultNotificationPreferences,
  normalizeNotificationPreferences,
  sanitizeNotificationClick,
  sanitizeNotificationPayload,
  sanitizeNotificationText
} from './notifications'

describe('notification preferences', () => {
  it('defaults to enabled with all categories on', () => {
    expect(defaultNotificationPreferences()).toEqual({
      version: 1,
      enabled: true,
      categories: { approvals: true, replies: true, rooms: true }
    })
  })

  it('normalizes partial and malformed persisted records', () => {
    expect(normalizeNotificationPreferences(null)).toEqual(defaultNotificationPreferences())
    expect(normalizeNotificationPreferences([])).toEqual(defaultNotificationPreferences())
    expect(
      normalizeNotificationPreferences({ enabled: false, categories: { approvals: false, replies: 'yes' } })
    ).toEqual({
      version: 1,
      enabled: false,
      categories: { approvals: false, replies: true, rooms: true }
    })
  })
})

describe('notification text sanitisation', () => {
  it('collapses control characters and whitespace', () => {
    expect(sanitizeNotificationText('  hello\n\tworld\u0000  ', 100)).toBe('hello world')
  })

  it('truncates by Unicode code points without splitting surrogate pairs', () => {
    const text = '😀'.repeat(12)
    const out = sanitizeNotificationText(text, 10)
    expect(Array.from(out)).toHaveLength(10)
    expect(out.endsWith('…')).toBe(true)
    expect([...out].every((char) => char === '😀' || char === '…')).toBe(true)
    expect(out).toBe('😀'.repeat(9) + '…')
  })

  it('accepts payloads and trims/limits every field', () => {
    const payload = sanitizeNotificationPayload({
      key: `key-${'x'.repeat(700)}`,
      category: 'replies',
      kind: 'reply',
      title: `title\n${'t'.repeat(300)}`,
      body: `body\t${'b'.repeat(700)}`,
      botId: ' bot-1 ',
      roomId: 'room-1\n',
      decisionId: 'dec-1'
    })
    expect(payload).not.toBeNull()
    expect(Array.from(payload!.key)).toHaveLength(512)
    expect(Array.from(payload!.title)).toHaveLength(NOTIFICATION_TITLE_MAX)
    expect(Array.from(payload!.body)).toHaveLength(NOTIFICATION_BODY_MAX)
    expect(payload).toMatchObject({
      category: 'replies',
      kind: 'reply',
      botId: 'bot-1',
      roomId: 'room-1',
      decisionId: 'dec-1'
    })
  })

  it('rejects malformed payloads and click objects', () => {
    expect(sanitizeNotificationPayload(undefined)).toBeNull()
    expect(sanitizeNotificationPayload({ key: 'k', category: 'bogus', title: 't', body: 'b' })).toBeNull()
    expect(sanitizeNotificationPayload({ key: '', category: 'replies', title: 't', body: 'b' })).toBeNull()
    expect(sanitizeNotificationPayload({ key: 'k', category: 'replies', title: ' ', body: '\n' })).toBeNull()
    expect(sanitizeNotificationClick({})).toBeUndefined()
    expect(sanitizeNotificationClick({ kind: 'nope', botId: '' })).toBeUndefined()
    expect(sanitizeNotificationClick({ kind: 'reply', botId: 'bot-1' })).toEqual({ kind: 'reply', botId: 'bot-1' })
  })
})

describe('bounded key set', () => {
  it('keeps the most recent keys and refreshes on re-add', () => {
    const keys = createBoundedKeySet(2)
    keys.add('a')
    keys.add('b')
    keys.add('a')
    keys.add('c')
    expect(keys.has('a')).toBe(true)
    expect(keys.has('b')).toBe(false)
    expect(keys.has('c')).toBe(true)
    expect(keys.size).toBe(2)
    keys.clear()
    expect(keys.size).toBe(0)
  })
})
