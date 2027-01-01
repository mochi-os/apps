// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Route as AppRoute } from '@/routes/_authenticated/app/$appId'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { requestHelpers } from '@mochi/web'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { InstalledApp, Permission } from '@/api/types/apps'
import { Apps } from './index'

i18n.loadAndActivate({ locale: 'en', messages: {} })

// The route the app page reads its id and tab from, and where it navigates.
const router = vi.hoisted(() => ({
  navigate: vi.fn(),
  appId: '',
  tab: undefined as string | undefined,
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => router.navigate,
    useRouter: () => ({ history: { canGoBack: () => false, back: vi.fn() } }),
    createFileRoute: () => (options: object) => ({
      options,
      useParams: () => ({ appId: router.appId }),
      useSearch: () => (router.tab ? { tab: router.tab } : {}),
    }),
  }
})

// Every request the pages make goes through requestHelpers, answered below
// by path.
vi.mock('@mochi/web', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mochi/web')>()
  return {
    ...actual,
    requestHelpers: { ...actual.requestHelpers, get: vi.fn(), post: vi.fn() },
  }
})

const NOTES = '1notes' + 'a'.repeat(44)

interface Server {
  installed: InstalledApp[]
  allowed: boolean
  administrator: boolean
  updates: { id: string; name: string; current: string; available: string }[]
  granted: Permission[]
  catalog: {
    permission: string
    name: string
    restricted: boolean
    admin: boolean
  }[]
}

let server: Server

function app(fields: Partial<InstalledApp> = {}): InstalledApp {
  return {
    id: NOTES,
    name: 'Notes',
    active: '1.0',
    latest: '1.0',
    fingerprint: '1no-tes-aaa',
    ...fields,
  }
}

function answer(url: string): unknown {
  switch (url) {
    case '-/list':
      return {
        installed: server.installed,
        development: [],
        install: { allowed: server.allowed },
        administrator: server.administrator,
      }
    case '-/market':
      return { apps: [] }
    case '-/updates':
      return { updates: server.updates }
    case '-/user/preferences/app':
      return {
        versions: ['1.0'],
        tracks: {},
        default_track: '',
        user: null,
        system: null,
        administrator: server.administrator,
        track: { warning: '' },
      }
    case '-/permissions/list':
      return { permissions: server.granted }
    case '-/permissions/catalog':
      return { permissions: server.catalog }
    case '-/system/remove':
      return { removed: true, id: NOTES }
    case '-/install/file':
      return { installed: true, id: NOTES, version: '2.0' }
    case '-/permissions/set':
      return {}
  }
  throw new Error(`unexpected request ${url}`)
}

const get = vi.mocked(requestHelpers.get)
const post = vi.mocked(requestHelpers.post)

function requested(calls: unknown[][], url: string) {
  return calls.filter(([path]) => path === url)
}

let client: QueryClient

function renderPage(page: ReactNode) {
  return render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={client}>{page}</QueryClientProvider>
    </I18nProvider>
  )
}

function AppPage() {
  const Page = AppRoute.options.component!
  return <Page />
}

async function openActions() {
  const user = userEvent.setup()
  const [trigger] = await screen.findAllByRole('button', {
    name: 'App actions',
  })
  await user.click(trigger)
  return user
}

function fileInput() {
  return document.querySelector<HTMLInputElement>('input[type="file"]')
}

function uploaded(call: unknown[] | undefined): FormData {
  expect(call?.[0]).toBe('-/install/file')
  return call?.[1] as FormData
}

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  server = {
    installed: [app()],
    allowed: true,
    administrator: true,
    updates: [],
    granted: [],
    catalog: [],
  }
  router.navigate.mockReset()
  router.appId = NOTES
  router.tab = undefined
  get.mockReset()
  get.mockImplementation(((url: string) =>
    Promise.resolve(answer(url))) as typeof requestHelpers.get)
  post.mockReset()
  post.mockImplementation(((url: string) =>
    Promise.resolve(answer(url))) as typeof requestHelpers.post)
})

describe('Apps page when the list fails to load', () => {
  it('says so and offers to try again, rather than a blank section', async () => {
    let down = true
    get.mockImplementation(((url: string) =>
      url === '-/list' && down
        ? Promise.reject(new Error('apps are down'))
        : Promise.resolve(answer(url))) as typeof requestHelpers.get)
    renderPage(<Apps />)
    expect(await screen.findByText('apps are down')).toBeInTheDocument()
    expect(screen.queryByText('No apps installed')).toBeNull()

    down = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Notes')).toBeInTheDocument()
    expect(screen.queryByText('apps are down')).toBeNull()
  })
})

describe('Apps page actions', () => {
  it('offers an administrator installing from a file and cleaning up', async () => {
    renderPage(<Apps />)
    await openActions()
    expect(
      await screen.findByRole('menuitem', { name: 'Install from file' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: 'Clean up unused versions' })
    ).toBeInTheDocument()
    expect(fileInput()).not.toBeNull()
  })

  it('offers a user who may install neither installing from a file nor cleaning up', async () => {
    server.administrator = false
    renderPage(<Apps />)
    await openActions()
    expect(
      await screen.findByRole('menuitem', { name: 'Install from publisher' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('menuitem', { name: 'Install from file' })
    ).toBeNull()
    expect(
      screen.queryByRole('menuitem', { name: 'Clean up unused versions' })
    ).toBeNull()
    expect(fileInput()).toBeNull()
  })

  it('offers updating all to a user who may upgrade', async () => {
    server.administrator = false
    server.updates = [
      { id: NOTES, name: 'Notes', current: '1.0', available: '2.0' },
    ]
    renderPage(<Apps />)
    await waitFor(() =>
      expect(requested(get.mock.calls, '-/updates')).toHaveLength(1)
    )
    await openActions()
    expect(
      await screen.findByRole('menuitem', { name: 'Update all' })
    ).toBeInTheDocument()
  })

  it('asks no publisher on behalf of a user who may not upgrade, and offers no menu', async () => {
    server.administrator = false
    server.allowed = false
    server.updates = [
      { id: NOTES, name: 'Notes', current: '1.0', available: '2.0' },
    ]
    renderPage(<Apps />)
    expect(await screen.findByText('Notes')).toBeInTheDocument()
    expect(requested(get.mock.calls, '-/updates')).toHaveLength(0)
    expect(
      screen.queryAllByRole('button', { name: 'App actions' })
    ).toHaveLength(0)
  })

  it('offers no update held from before to a user who may not upgrade', async () => {
    server.administrator = false
    server.allowed = false
    client.setQueryData(['apps', 'updates'], {
      updates: [{ id: NOTES, name: 'Notes', current: '1.0', available: '2.0' }],
    })
    renderPage(<Apps />)
    expect(await screen.findByText('Notes')).toBeInTheDocument()
    expect(
      screen.queryAllByRole('button', { name: 'App actions' })
    ).toHaveLength(0)
    expect(screen.queryByText('Update all')).toBeNull()
  })

  it('installs a new app from a file with no directory choice and no app named', async () => {
    renderPage(<Apps />)
    const user = await openActions()
    await user.click(
      await screen.findByRole('menuitem', { name: 'Install from file' })
    )
    const file = new File(['zip'], 'notes.zip', { type: 'application/zip' })
    await user.upload(fileInput()!, file)
    const dialog = await screen.findByRole('dialog', {
      name: 'Install from file',
    })
    expect(within(dialog).getByText('notes.zip')).toBeInTheDocument()
    expect(within(dialog).queryByRole('switch')).toBeNull()
    expect(within(dialog).queryByText('Add to directory')).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Install' }))
    await waitFor(() =>
      expect(requested(post.mock.calls, '-/install/file')).toHaveLength(1)
    )
    const form = uploaded(requested(post.mock.calls, '-/install/file')[0])
    expect(form.get('file')).toBeInstanceOf(File)
    expect([...form.keys()]).toEqual(['file'])
  })
})

describe('App page actions', () => {
  it('removes an app only once the administrator confirms, then leaves its page', async () => {
    server.installed = [app({ removable: true })]
    renderPage(<AppPage />)
    const user = await openActions()
    await user.click(await screen.findByRole('menuitem', { name: 'Remove' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove Notes?' })
    expect(requested(post.mock.calls, '-/system/remove')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() =>
      expect(requested(post.mock.calls, '-/system/remove')).toEqual([
        ['-/system/remove', { id: NOTES }, expect.anything()],
      ])
    )
    await waitFor(() =>
      expect(router.navigate).toHaveBeenCalledWith({ to: '/' })
    )
  })

  it('removes nothing when the confirmation is cancelled', async () => {
    server.installed = [app({ removable: true })]
    renderPage(<AppPage />)
    const user = await openActions()
    await user.click(await screen.findByRole('menuitem', { name: 'Remove' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove Notes?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(requested(post.mock.calls, '-/system/remove')).toHaveLength(0)
  })

  it('offers no actions for an app that is neither removable nor installed from a file', async () => {
    renderPage(<AppPage />)
    expect(await screen.findByText('Application ID')).toBeInTheDocument()
    expect(
      screen.queryAllByRole('button', { name: 'App actions' })
    ).toHaveLength(0)
    expect(fileInput()).toBeNull()
  })

  it('offers a removable app no new version from a file unless it was installed from one', async () => {
    server.installed = [app({ removable: true })]
    renderPage(<AppPage />)
    await openActions()
    expect(
      await screen.findByRole('menuitem', { name: 'Remove' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('menuitem', { name: 'Install new version from file' })
    ).toBeNull()
  })

  it('installs a new version of an app installed from a file under its id', async () => {
    server.installed = [app({ uploaded: true })]
    renderPage(<AppPage />)
    const user = await openActions()
    await user.click(
      await screen.findByRole('menuitem', {
        name: 'Install new version from file',
      })
    )
    await waitFor(() =>
      expect(requested(get.mock.calls, '-/user/preferences/app')).toHaveLength(
        1
      )
    )
    const file = new File(['zip'], 'notes-2.zip', { type: 'application/zip' })
    await user.upload(fileInput()!, file)
    const dialog = await screen.findByRole('dialog', {
      name: 'Install new version from file',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Install' }))
    await waitFor(() =>
      expect(requested(post.mock.calls, '-/install/file')).toHaveLength(1)
    )
    const form = uploaded(requested(post.mock.calls, '-/install/file')[0])
    expect(form.get('app')).toBe(NOTES)
    // The versions the page shows are read again for the new one.
    await waitFor(() =>
      expect(requested(get.mock.calls, '-/user/preferences/app')).toHaveLength(
        2
      )
    )
  })
})

describe('App page when the list fails to load', () => {
  it('says so and offers to try again, rather than that the app is missing', async () => {
    let down = true
    get.mockImplementation(((url: string) =>
      url === '-/list' && down
        ? Promise.reject(new Error('apps are down'))
        : Promise.resolve(answer(url))) as typeof requestHelpers.get)
    renderPage(<AppPage />)
    expect(await screen.findByText('apps are down')).toBeInTheDocument()
    expect(screen.queryByText('App not found')).toBeNull()

    down = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect((await screen.findAllByText('Notes')).length).toBeGreaterThan(0)
  })

  it('still says an app the list does not hold is missing', async () => {
    server.installed = []
    renderPage(<AppPage />)
    expect(
      (await screen.findAllByText('App not found')).length
    ).toBeGreaterThan(0)
  })
})

describe('Granting a permission', () => {
  beforeEach(() => {
    router.tab = 'permissions'
    server.catalog = [
      {
        permission: 'accounts/read',
        name: 'Read connected accounts',
        restricted: false,
        admin: false,
      },
      {
        permission: 'users/read',
        name: 'Read user data',
        restricted: true,
        admin: true,
      },
    ]
  })

  async function choose(name: string) {
    renderPage(<AppPage />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Grant' }))
    const list = await screen.findByRole('dialog', { name: 'Grant permission' })
    await user.click(within(list).getByText(name))
    return user
  }

  const confirmation = () =>
    screen.findByRole('dialog', { name: 'Grant permission?' })

  it('grants a standard permission at once', async () => {
    await choose('Read connected accounts')
    await waitFor(() =>
      expect(requested(post.mock.calls, '-/permissions/set')).toEqual([
        [
          '-/permissions/set',
          { app: NOTES, permission: 'accounts/read', enabled: 'true' },
          expect.anything(),
        ],
      ])
    )
    expect(screen.queryByText('Grant permission?')).toBeNull()
  })

  it('asks before granting a restricted permission, and grants it on confirmation', async () => {
    const user = await choose('Read user data')
    const dialog = await confirmation()
    expect(requested(post.mock.calls, '-/permissions/set')).toHaveLength(0)
    await user.click(
      within(dialog).getByRole('button', { name: 'Grant permission' })
    )
    await waitFor(() =>
      expect(requested(post.mock.calls, '-/permissions/set')).toEqual([
        [
          '-/permissions/set',
          { app: NOTES, permission: 'users/read', enabled: 'true' },
          expect.anything(),
        ],
      ])
    )
  })

  it('grants no restricted permission when the confirmation is cancelled', async () => {
    const user = await choose('Read user data')
    const dialog = await confirmation()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(requested(post.mock.calls, '-/permissions/set')).toHaveLength(0)
  })
})
