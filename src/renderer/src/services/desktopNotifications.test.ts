import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopNotificationClick, NotificationsRequest, NotificationsView } from '@shared/notifications'
import type { DispatchMcpBridge, DispatchMcpStateView } from '@shared/dispatchMcp'
import { useRooms } from '@/rooms/roomStore'
import { useBotStore } from '@/store/botStore'
import { usePrefsStore } from '@/store/prefsStore'
import type { Bot } from '@/types'
import { notifyBotReply, startDesktopNotifications } from './desktopNotifications'

const originalLocale = usePrefsStore.getState().locale
const originalRooms = useRooms.getState()
const originalBots = useBotStore.getState().bots
const originalAccounts = useBotStore.getState().accounts
const originalSelected = useBotStore.getState().selectedBotId

function makeBot(id: string, name: string, unread = 0): Bot {
  return {
    id,
    name,
    emoji: '🤖',
    description: '',
    platformId: 'meta-muse',
    groupId: 'grp-1',
    accountIds: [],
    activeAccountId: '',
    memory: [],
    notes: '',
    createdAt: Date.now(),
    unread
  }
}

function notificationView(request: NotificationsRequest): NotificationsView {
  return {
    state: { supported: true, enabled: true, categories: { approvals: true, replies: true, rooms: true } },
    ...(request.op === 'send' || request.op === 'test' ? { sendResult: { shown: true } } : {})
  }
}

describe('desktop notification service', () => {
  const notificationRequests: NotificationsRequest[] = []
  const clickListeners = new Set<(payload: DesktopNotificationClick) => void>()
  let focusState: { visibilityState: string; focused: boolean }
  let unsubscribe: (() => void) | undefined

  beforeEach(() => {
    notificationRequests.length = 0
    clickListeners.clear()
    focusState = { visibilityState: 'hidden', focused: false }
    usePrefsStore.setState({ locale: 'en' })
    useRooms.setState({ rooms: [], errors: {} })
    useBotStore.setState({ bots: [], accounts: {}, selectedBotId: null, canvasOpen: false, settingsOpen: false })

    const dispatchState: DispatchMcpStateView = {
      config: {
        allowedTargets: [],
        confirmEachTask: true,
        categoryPolicies: { read: 'allow', send: 'ask', manage: 'deny', file: 'deny', credentials: 'deny', payment: 'deny' },
        hasToken: false,
        tokens: []
      },
      runtime: { running: false },
      decisions: [
        {
          id: 'dispatch:1',
          tokenId: 'tok-1',
          tokenLabel: 'Claude Desktop',
          clientAddress: '127.0.0.1',
          tool: 'delegate_task',
          category: 'send',
          target: 'acc-1:agent-1',
          agentName: 'Research Bot',
          summary: 'Summarize the notes',
          createdAtMs: Date.now(),
          expiresAtMs: Date.now() + 60_000,
          status: 'pending'
        }
      ]
    }
    const dispatchMcp: Partial<DispatchMcpBridge> = {
      request: vi.fn(async (request: { op: string }) =>
        request.op === 'listPendingDecisions' ? dispatchState : { ...dispatchState, decisions: [] }
      ),
      onDecisionsChanged: () => () => {}
    }
    const bridge = {
      notifications: {
        request: vi.fn(async (request: NotificationsRequest) => {
          notificationRequests.push(request)
          return notificationView(request)
        }),
        onClick: (listener: (payload: DesktopNotificationClick) => void) => {
          clickListeners.add(listener)
          return () => clickListeners.delete(listener)
        }
      },
      dispatchMcp,
      credentialVault: {
        request: vi.fn(async () => ({ decisions: [] })),
        onDecisionsChanged: () => () => {}
      }
    }
    vi.stubGlobal('window', { electron: bridge })
    vi.stubGlobal('document', {
      get visibilityState() {
        return focusState.visibilityState
      },
      hasFocus: () => focusState.focused
    })
  })

  afterEach(() => {
    unsubscribe?.()
    unsubscribe = undefined
    useRooms.setState({ rooms: originalRooms.rooms, errors: originalRooms.errors })
    useBotStore.setState({
      bots: originalBots,
      accounts: originalAccounts,
      selectedBotId: originalSelected,
      canvasOpen: false,
      settingsOpen: false
    })
    usePrefsStore.setState({ locale: originalLocale })
    vi.unstubAllGlobals()
  })

  it('notifies internal Decision Inbox approvals, room finals/errors, and bot replies', async () => {
    useRooms.setState({
      rooms: [
        { id: 'room-1', title: 'Launch room', members: [], messages: [], mode: 'auto', limit: 8, brief: '' }
      ],
      errors: {}
    })
    unsubscribe = startDesktopNotifications()
    await vi.waitFor(() => {
      expect(notificationRequests.some((r) => r.op === 'send' && r.payload.key === 'approval:dispatch:1')).toBe(true)
    })
    const dispatchNotice = notificationRequests.find((r) => r.op === 'send' && r.payload.key === 'approval:dispatch:1')
    expect(dispatchNotice).toMatchObject({
      op: 'send',
      payload: {
        category: 'approvals',
        kind: 'approval',
        title: 'Allow Claude Desktop to send a task to Research Bot?',
        decisionId: 'dispatch:1'
      }
    })

    useRooms.setState({
      rooms: [
        {
          id: 'room-1',
          title: 'Launch room',
          members: [],
          messages: [{ id: 'post-1', author: 'Muse', authorBotId: 'bot-1', text: '[FINAL]\nShip it', final: true }],
          mode: 'auto',
          limit: 8,
          brief: 'Launch',
          finalId: 'post-1'
        }
      ]
    })
    await vi.waitFor(() => {
      expect(notificationRequests.some((r) => r.op === 'send' && r.payload.key === 'room-final:room-1:post-1')).toBe(true)
    })
    expect(notificationRequests.find((r) => r.op === 'send' && r.payload.key === 'room-final:room-1:post-1')).toMatchObject({
      payload: { category: 'rooms', kind: 'room-final', title: 'Launch room', body: 'Ship it', roomId: 'room-1' }
    })

    useRooms.setState({ errors: { 'room-1': '@Muse 正忙或已断开连接' } })
    await vi.waitFor(() => {
      expect(notificationRequests.some((r) => r.op === 'send' && r.payload.kind === 'room-error')).toBe(true)
    })
    expect(notificationRequests.find((r) => r.op === 'send' && r.payload.kind === 'room-error')).toMatchObject({
      payload: { title: 'Launch room needs attention', body: '@Muse 正忙或已断开连接', roomId: 'room-1' }
    })

    const bot = makeBot('bot-1', 'Muse')
    notifyBotReply(bot, { id: 'msg-1', accountId: 'acc-1', text: 'All **done** here' })
    expect(notificationRequests.find((r) => r.op === 'send' && r.payload.key === 'reply:bot-1:msg-1')).toMatchObject({
      payload: { category: 'replies', kind: 'reply', title: 'Muse', body: 'All done here', botId: 'bot-1' }
    })
  })

  it('suppresses a reply while its chat is focused and routes notification clicks', async () => {
    useBotStore.setState({ bots: [makeBot('bot-1', 'Muse'), makeBot('bot-2', 'Hermes', 2)], selectedBotId: 'bot-1' })
    focusState = { visibilityState: 'visible', focused: true }
    unsubscribe = startDesktopNotifications()
    await vi.waitFor(() => {
      expect(notificationRequests.some((r) => r.op === 'setBadgeCount' && r.count === 2)).toBe(true)
    })

    notifyBotReply(makeBot('bot-1', 'Muse'), { id: 'msg-2', accountId: 'acc-1', text: 'Visible reply' })
    expect(notificationRequests.some((r) => r.op === 'send' && r.payload.key === 'reply:bot-1:msg-2')).toBe(false)

    for (const listener of clickListeners) listener({ kind: 'reply', botId: 'bot-1' })
    expect(useBotStore.getState().selectedBotId).toBe('bot-1')
    for (const listener of clickListeners) listener({ kind: 'approval' })
    expect(useBotStore.getState().canvasOpen).toBe(true)
  })
})
