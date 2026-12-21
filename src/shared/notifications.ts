export const NOTIFICATIONS_CHANNEL = 'botark:notifications'
export const NOTIFICATIONS_CLICK_CHANNEL = 'botark:notifications:click'
export const NOTIFICATIONS_STATE_CHANGED_CHANNEL = 'botark:notifications:state-changed'

export const NOTIFICATION_CATEGORIES = ['approvals', 'replies', 'rooms'] as const

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]
export type NotificationKind = 'approval' | 'reply' | 'room-final' | 'room-error' | 'test'

export type NotificationSendReason =
  | 'disabled'
  | 'category-disabled'
  | 'unsupported'
  | 'duplicate'
  | 'rate-limited'
  | 'empty'
  | 'error'

export interface NotificationPreferences {
  version: 1
  enabled: boolean
  categories: Record<NotificationCategory, boolean>
}

export interface NotificationState {
  supported: boolean
  enabled: boolean
  categories: Record<NotificationCategory, boolean>
}

export interface DesktopNotificationPayload {
  /** Stable per-item dedupe key, e.g. `reply:<botId>:<messageId>` or `approval:<id>`. */
  key: string
  category: NotificationCategory
  title: string
  body: string
  kind?: NotificationKind
  botId?: string
  roomId?: string
  decisionId?: string
}

export interface DesktopNotificationClick {
  kind?: NotificationKind
  botId?: string
  roomId?: string
  decisionId?: string
}

export interface NotificationSendResult {
  shown: boolean
  reason?: NotificationSendReason
}

export interface NotificationsView {
  state: NotificationState
  sendResult?: NotificationSendResult
  badgeCount?: number
}

export type NotificationsRequest =
  | { op: 'getState' }
  | { op: 'setEnabled'; enabled: boolean }
  | { op: 'setCategory'; category: NotificationCategory; enabled: boolean }
  | { op: 'send'; payload: DesktopNotificationPayload }
  | { op: 'test'; title: string; body: string }
  | { op: 'setBadgeCount'; count: number }

export interface NotificationsBridge {
  request(request: NotificationsRequest): Promise<NotificationsView>
  onClick(listener: (payload: DesktopNotificationClick) => void): () => void
  onStateChanged?(listener: (state: NotificationState) => void): () => void
}

export const NOTIFICATION_TITLE_MAX = 200
export const NOTIFICATION_BODY_MAX = 500
export const NOTIFICATION_KEY_MAX = 512
export const NOTIFICATION_ID_MAX = 512
export const NOTIFICATION_RATE_LIMIT_WINDOW_MS = 5_000
export const NOTIFICATION_RATE_LIMIT_MAX = 10
export const NOTIFICATION_BADGE_MAX = 9_999

export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    version: 1,
    enabled: true,
    categories: {
      approvals: true,
      replies: true,
      rooms: true
    }
  }
}

export function isNotificationCategory(value: unknown): value is NotificationCategory {
  return typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value)
}

export function isNotificationKind(value: unknown): value is NotificationKind {
  return (
    value === 'approval' ||
    value === 'reply' ||
    value === 'room-final' ||
    value === 'room-error' ||
    value === 'test'
  )
}

export function normalizeNotificationPreferences(raw: unknown): NotificationPreferences {
  const base = defaultNotificationPreferences()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const record = raw as Record<string, unknown>
  const rawCategories =
    record['categories'] && typeof record['categories'] === 'object' && !Array.isArray(record['categories'])
      ? (record['categories'] as Record<string, unknown>)
      : undefined
  return {
    version: 1,
    enabled: typeof record['enabled'] === 'boolean' ? record['enabled'] : base.enabled,
    categories: {
      approvals:
        typeof rawCategories?.['approvals'] === 'boolean' ? rawCategories['approvals'] : base.categories.approvals,
      replies: typeof rawCategories?.['replies'] === 'boolean' ? rawCategories['replies'] : base.categories.replies,
      rooms: typeof rawCategories?.['rooms'] === 'boolean' ? rawCategories['rooms'] : base.categories.rooms
    }
  }
}

/** Collapse control characters/whitespace and truncate by Unicode code points. */
export function sanitizeNotificationText(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') return ''
  const clean = value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean || maxChars <= 0) return ''
  const chars = Array.from(clean)
  if (chars.length <= maxChars) return clean
  return `${chars.slice(0, Math.max(0, maxChars - 1)).join('').trimEnd()}…`
}

function sanitizeId(value: unknown): string | undefined {
  const clean = sanitizeNotificationText(value, NOTIFICATION_ID_MAX)
  return clean || undefined
}

export function sanitizeNotificationPayload(raw: unknown): DesktopNotificationPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (!isNotificationCategory(record['category'])) return null
  const key = sanitizeNotificationText(record['key'], NOTIFICATION_KEY_MAX)
  const title = sanitizeNotificationText(record['title'], NOTIFICATION_TITLE_MAX)
  const body = sanitizeNotificationText(record['body'], NOTIFICATION_BODY_MAX)
  if (!key || (!title && !body)) return null
  const kind = isNotificationKind(record['kind']) ? record['kind'] : undefined
  const botId = sanitizeId(record['botId'])
  const roomId = sanitizeId(record['roomId'])
  const decisionId = sanitizeId(record['decisionId'])
  return {
    key,
    category: record['category'],
    title,
    body,
    ...(kind ? { kind } : {}),
    ...(botId ? { botId } : {}),
    ...(roomId ? { roomId } : {}),
    ...(decisionId ? { decisionId } : {})
  }
}

export function sanitizeNotificationClick(raw: unknown): DesktopNotificationClick | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const kind = isNotificationKind(record['kind']) ? record['kind'] : undefined
  const botId = sanitizeId(record['botId'])
  const roomId = sanitizeId(record['roomId'])
  const decisionId = sanitizeId(record['decisionId'])
  if (!kind && !botId && !roomId && !decisionId) return undefined
  return {
    ...(kind ? { kind } : {}),
    ...(botId ? { botId } : {}),
    ...(roomId ? { roomId } : {}),
    ...(decisionId ? { decisionId } : {})
  }
}

export interface BoundedKeySet {
  readonly size: number
  has(key: string): boolean
  add(key: string): void
  delete(key: string): void
  clear(): void
}

/** Insertion-ordered bounded set; re-adding refreshes recency. */
export function createBoundedKeySet(limit = 512): BoundedKeySet {
  const max = Math.max(1, Math.trunc(limit))
  const keys = new Set<string>()
  return {
    get size() {
      return keys.size
    },
    has(key) {
      return keys.has(key)
    },
    add(key) {
      if (keys.has(key)) keys.delete(key)
      keys.add(key)
      while (keys.size > max) {
        const oldest = keys.values().next().value
        if (oldest === undefined) break
        keys.delete(oldest)
      }
    },
    delete(key) {
      keys.delete(key)
    },
    clear() {
      keys.clear()
    }
  }
}
