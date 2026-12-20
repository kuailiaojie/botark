import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { PlatformId } from '@adapters/types'
import { translate } from '@/lib/i18n'
import { useBotStore } from '@/store/botStore'
import { usePrefsStore } from '@/store/prefsStore'
import type { BotAccount } from '@/types'
import { BotConnectionsSection } from './BotConnectionsSection'
import type { SettingsActivity, SettingsTab } from './SettingsView'

const activity: SettingsActivity = {
  busy: false,
  setBusy: () => {},
  setHint: () => {},
  setError: () => {}
}

const proxyPool = {
  pool: [],
  accountProxies: {},
  refresh: async () => {},
  assignMuseProxies: async () => {}
} as unknown as Parameters<typeof BotConnectionsSection>[0]['proxyPool']

const dot = { dotMetaMap: {}, refresh: async () => {} }

// SSR uses zustand's initial state snapshot, whose locale depends on the host
// (zh-CN on some dev machines, en on CI). Derive expected copy from that same
// snapshot so the test is locale-independent.
const l = (key: string) => translate(usePrefsStore.getInitialState().locale, key)

function render(tab: SettingsTab, accounts: Record<string, BotAccount> = {}) {
  const accountsByPlatform = new Map<PlatformId, BotAccount[]>()
  for (const account of Object.values(accounts)) {
    const list = accountsByPlatform.get(account.platformId) ?? []
    list.push(account)
    accountsByPlatform.set(account.platformId, list)
  }
  return renderToStaticMarkup(
    createElement(BotConnectionsSection, {
      active: true,
      tab,
      accountsByPlatform,
      botsByAccountId: new Map(),
      activity,
      credentialRevision: 0,
      proxyPool,
      dot,
      onSelectTab: () => {}
    })
  )
}

describe('BotConnectionsSection', () => {
  const initialBots = useBotStore.getState().bots
  const initialGroups = useBotStore.getState().groups
  const initialAccounts = useBotStore.getState().accounts

  afterEach(() => {
    useBotStore.setState({ bots: initialBots, groups: initialGroups, accounts: initialAccounts })
  })

  it('renders all platforms, the add-bot entry, and the bot management controls', () => {
    useBotStore.setState({ bots: [], groups: [{ id: 'g-work', name: 'Workspace' }], accounts: {} })
    const html = render('bot-connections')
    expect(html).toContain(l('Bot Connections'))
    expect(html).toContain(l('New bot'))
    expect(html).toContain('Meta Muse')
    expect(html).toContain('ChatGPT Dot')
    expect(html).toContain('Grok Bot')
    expect(html).toContain('Orca')
    expect(html).toContain(l('All bots'))
  })

  it('renders a deep-linked platform tab inside Bot Connections with a way back', () => {
    useBotStore.setState({ bots: [], groups: [{ id: 'g-work', name: 'Workspace' }], accounts: {} })
    const html = render('gemini-accounts')
    expect(html).toContain(l('Bot Connections'))
    expect(html).toContain(l('Add Gemini account'))
    expect(html).toContain('Meta Muse')
    expect(html).toContain(l('New bot'))
  })
})
