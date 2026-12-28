// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  Button,
  cn,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  GeneralError,
  PageHeader,
  Main,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Skeleton,
  usePageTitle,
  getErrorMessage,
  toastAction,
  Section,
  FieldRow,
  DataChip,
  ResponsiveDialog,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
  naturalCompare,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  getAppPath,
} from '@mochi/web'
import {
  Check,
  Download,
  Loader2,
  MoreHorizontal,
  Plus,
  Shield,
  ShieldAlert,
  Trash2,
  X,
  Package,
} from 'lucide-react'
import type { Permission, InstalledApp } from '@/api/types/apps'
import {
  appPermissionsQuery,
  appVersionsQuery,
  permissionCatalogQuery,
} from '@/lib/queries'
import { useInstalledAppsQuery, useRemoveMutation } from '@/hooks/useApps'
import {
  useAppPermissions,
  usePermissionCatalog,
  useSetPermission,
} from '@/hooks/usePermissions'
import {
  useAppVersions,
  useSetUserVersion,
  useSetSystemVersion,
} from '@/hooks/useVersions'
import { useFileInstall } from '@/features/apps/components/file-install'

type TabType = 'details' | 'versions' | 'permissions'

export const Route = createFileRoute('/_authenticated/app/$appId')({
  // The tabs' data, asked for beside the route's code rather than once the
  // page has mounted. Not awaited: the page's hooks join it.
  loader: ({ context, params }) => {
    const { queryClient } = context
    void queryClient.prefetchQuery(appVersionsQuery(params.appId))
    void queryClient.prefetchQuery(appPermissionsQuery(params.appId))
    void queryClient.prefetchQuery(permissionCatalogQuery())
  },
  component: AppPage,
  validateSearch: (search: Record<string, unknown>): { tab?: TabType } => {
    const tab = search.tab
    if (tab === 'details' || tab === 'versions' || tab === 'permissions') {
      return { tab }
    }
    return {}
  },
})

function AppPage() {
  const { t } = useLingui()
  const { appId } = Route.useParams()
  const { tab } = Route.useSearch()
  const navigate = useNavigate()
  const activeTab = tab ?? 'details'
  const {
    data: appsData,
    isLoading: isLoadingApps,
    error: appsError,
    refetch: refetchApps,
  } = useInstalledAppsQuery()
  const fileInstall = useFileInstall(appId)
  const removeMutation = useRemoveMutation()
  const [confirmRemove, setConfirmRemove] = useState(false)

  // Prefetch versions and permissions data so tabs load instantly
  useAppVersions(appId)
  useAppPermissions(appId)
  usePermissionCatalog()

  const setActiveTab = (newTab: TabType) => {
    void navigate({
      to: '/app/$appId',
      params: { appId },
      search: newTab === 'details' ? {} : { tab: newTab },
      replace: true,
    })
  }
  const goBackToApps = () => navigate({ to: '/' })

  // Find app in installed or development apps
  const app =
    appsData?.installed?.find((a) => a.id === appId) ||
    appsData?.development?.find((a) => a.id === appId)

  usePageTitle(app?.name ?? t`App`)

  const handleRemove = async () => {
    try {
      await toastAction(removeMutation.mutateAsync({ id: appId }), {
        loading: t`Removing...`,
        success: t`App removed`,
        error: (err) => getErrorMessage(err, t`Failed to remove app`),
      })
      setConfirmRemove(false)
      void navigate({ to: '/' })
    } catch {
      // toastAction already showed error
    }
  }

  if (isLoadingApps) {
    return (
      <>
        <PageHeader
          title={<Skeleton className='h-8 w-48' />}
          icon={<Skeleton className='size-4 rounded-md md:size-5' />}
          back={{ label: t`Back to apps`, onFallback: goBackToApps }}
        />
        <Main className='space-y-8 pt-2'>
          <div className='flex items-center border-b'>
            <div className='-mb-px flex gap-1'>
              {[1, 2, 3].map((i) => (
                <div key={i} className='px-4 py-2'>
                  <Skeleton className='h-5 w-20' />
                </div>
              ))}
            </div>
          </div>
          <Skeleton className='h-64 w-full rounded-xl' />
        </Main>
      </>
    )
  }

  // A list that failed to load does not say the app is missing.
  if (appsError && !appsData) {
    return (
      <>
        <PageHeader
          title={t`App`}
          back={{ label: t`Back to apps`, onFallback: goBackToApps }}
        />
        <Main>
          <GeneralError
            error={appsError}
            minimal
            mode='inline'
            reset={() => void refetchApps()}
          />
        </Main>
      </>
    )
  }

  if (!app) {
    return (
      <>
        <PageHeader
          title={t`App not found`}
          back={{ label: t`Back to apps`, onFallback: goBackToApps }}
        />
        <Main>
          <EmptyState
            icon={Package}
            title={t`App not found`}
            description={t`The requested app could not be found.`}
          />
        </Main>
      </>
    )
  }

  const name = app.name
  // The list answers these flags to an administrator alone.
  const actionMenu =
    app.uploaded || app.removable ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant='ghost' size='icon' aria-label={t`App actions`}>
            <MoreHorizontal className='h-4 w-4' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          {app.uploaded && (
            <DropdownMenuItem onClick={fileInstall.choose}>
              <Download className='me-2 h-4 w-4' />
              <Trans>Install new version from file</Trans>
            </DropdownMenuItem>
          )}
          {app.removable && (
            <DropdownMenuItem onClick={() => setConfirmRemove(true)}>
              <Trash2 className='me-2 h-4 w-4' />
              <Trans>Remove</Trans>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : undefined

  return (
    <>
      {app.uploaded && fileInstall.element}
      <PageHeader
        title={app.name}
        icon={<Package className='size-4 md:size-5' />}
        back={{ label: t`Back to apps`, onFallback: goBackToApps }}
        menuAction={actionMenu}
      />
      {app.removable && (
        <ConfirmDialog
          open={confirmRemove}
          onOpenChange={setConfirmRemove}
          title={t`Remove ${name}?`}
          desc={t`This will remove ${name} from the server for every user.`}
          confirmText={t`Remove`}
          icon={<Trash2 className='size-4' />}
          destructive
          handleConfirm={handleRemove}
          isLoading={removeMutation.isPending}
        />
      )}
      <Main className='space-y-6 pt-2'>
        <div className='flex items-center border-b'>
          <div className='flex gap-1'>
            {(
              [
                ['details', t`Details`],
                ['versions', t`Versions`],
                ['permissions', t`Permissions`],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={cn(
                  'px-4 py-2 text-sm font-medium transition-colors',
                  '-mb-px border-b-2',
                  activeTab === tab
                    ? 'border-primary text-foreground'
                    : 'text-muted-foreground hover:text-foreground border-transparent'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className='pt-2'>
          {activeTab === 'details' && <DetailsTab app={app} />}
          {activeTab === 'versions' && <VersionsTab appId={appId} />}
          {activeTab === 'permissions' && (
            // Revoking permissions/write from the app serving this page would
            // lock the user out of the UI that undoes it. Identify "self" by
            // the served path, so it holds for the published copy (an entity
            // id) as well as the development app.
            <PermissionsTab
              appId={appId}
              appName={app.name}
              isSelf={!!app.paths?.includes(getAppPath().replace(/^\//, ''))}
            />
          )}
        </div>
      </Main>
    </>
  )
}

function DetailsTab({ app }: { app: InstalledApp }) {
  const { t } = useLingui()
  return (
    <Section title={t`Identity`}>
      <div className='divide-y-0'>
        <FieldRow label={t`Application ID`}>
          <DataChip value={app.id} truncate='middle' />
        </FieldRow>

        {app.fingerprint && (
          <FieldRow label={t`Fingerprint`}>
            <DataChip value={app.fingerprint} truncate='middle' />
          </FieldRow>
        )}

        <FieldRow label={t`Current version`}>
          <DataChip value={app.active} />
        </FieldRow>

        {(!!app.classes?.length ||
          !!app.services?.length ||
          !!app.paths?.length) && (
          <div className='mt-6 space-y-4 border-t pt-6'>
            <h4 className='text-muted-foreground mb-4 text-xs font-semibold tracking-wider uppercase'>
              <Trans>Technical capabilities</Trans>
            </h4>

            {app.classes && app.classes.length > 0 && (
              <FieldRow label={t`Provided classes`}>
                <div className='flex flex-wrap gap-2'>
                  {app.classes.map((c) => (
                    <DataChip key={c} value={c} />
                  ))}
                </div>
              </FieldRow>
            )}

            {app.services && app.services.length > 0 && (
              <FieldRow label={t`Enabled services`}>
                <div className='flex flex-wrap gap-2'>
                  {app.services.map((s) => (
                    <DataChip key={s} value={s} />
                  ))}
                </div>
              </FieldRow>
            )}

            {app.paths && app.paths.length > 0 && (
              <FieldRow label={t`HTTP paths`}>
                <div className='flex flex-wrap gap-2'>
                  {app.paths.map((p) => (
                    <DataChip key={p} value={`/${p}`} />
                  ))}
                </div>
              </FieldRow>
            )}
          </div>
        )}
      </div>
    </Section>
  )
}

function VersionsTab({ appId }: { appId: string }) {
  const { t } = useLingui()
  const {
    data: versionData,
    isLoading: isLoadingVersions,
    isError,
  } = useAppVersions(appId)
  const setUserVersion = useSetUserVersion()
  const setSystemVersion = useSetSystemVersion()

  const hasMultipleVersions = (versionData?.versions?.length ?? 0) > 1
  const hasTracks = Object.keys(versionData?.tracks ?? {}).length > 0
  const isAdmin = versionData?.administrator ?? false
  const defaultTrack = versionData?.default_track ?? ''

  // Resolve a version preference to a dropdown value, ensuring it matches an available option
  const resolveValue = (
    pref: { version: string; track: string } | null | undefined
  ) => {
    if (!pref) return 'default'
    if (pref.track) {
      if (versionData?.tracks?.[pref.track] !== undefined)
        return `track:${pref.track}`
      return 'default'
    }
    if (pref.version) {
      if (hasMultipleVersions && versionData?.versions?.includes(pref.version))
        return `version:${pref.version}`
      // Version set without a track — check if it matches a track's current version
      // Prefer the publisher's default track when multiple tracks share the same version
      const tracks = versionData?.tracks ?? {}
      if (defaultTrack && tracks[defaultTrack] === pref.version)
        return `track:${defaultTrack}`
      for (const [track, ver] of Object.entries(tracks)) {
        if (ver === pref.version) return `track:${track}`
      }
      return 'default'
    }
    return 'default'
  }

  const userValue = resolveValue(versionData?.user)
  const systemPref = versionData?.system
  const systemValue = resolveValue(systemPref)

  // Compute the effective "default" version for display
  const effectiveDefaultVersion = (() => {
    if (systemPref?.version) return systemPref.version
    if (systemPref?.track && versionData?.tracks?.[systemPref.track]) {
      return versionData.tracks[systemPref.track]
    }
    if (defaultTrack && versionData?.tracks?.[defaultTrack]) {
      return versionData.tracks[defaultTrack]
    }
    return ''
  })()

  const handleUserVersionChange = async (value: string) => {
    if (value === userValue) return
    const parsed = parseVersionValue(value)
    const { track } = parsed
    let { version } = parsed
    if (track && versionData?.tracks?.[track]) {
      version = versionData.tracks[track]
    }
    try {
      await toastAction(
        setUserVersion.mutateAsync({ app: appId, version, track }),
        {
          loading: t`Saving...`,
          success: t`Version changed`,
          error: (err) => getErrorMessage(err, t`Failed to update preference`),
        }
      )
    } catch {
      // toastAction already showed error
    }
  }

  const handleSystemVersionChange = async (value: string) => {
    if (value === systemValue) return
    const parsed = parseVersionValue(value)
    const { track } = parsed
    let { version } = parsed
    if (track && versionData?.tracks?.[track]) {
      version = versionData.tracks[track]
    }
    try {
      await toastAction(
        setSystemVersion.mutateAsync({ app: appId, version, track }),
        {
          loading: t`Saving...`,
          success: t`Default for all users updated`,
          error: (err) => getErrorMessage(err, t`Failed to update default`),
        }
      )
    } catch {
      // toastAction already showed error
    }
  }

  if (isLoadingVersions) {
    return (
      <div className='space-y-6'>
        <Skeleton className='h-48 w-full rounded-xl' />
      </div>
    )
  }

  if (isError || (!hasMultipleVersions && !hasTracks)) {
    return (
      <EmptyState
        icon={Package}
        title={t`Not versioned`}
        description={t`This app does not have version management`}
      />
    )
  }

  const renderVersionSelect = (
    value: string,
    onChange: (value: string) => void,
    disabled: boolean,
    defaultLabel: string
  ) => (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className='w-full'>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value='default'>{defaultLabel}</SelectItem>
        {hasTracks && (
          <SelectGroup>
            <SelectLabel>
              <Trans>Track</Trans>
            </SelectLabel>
            {Object.entries(versionData?.tracks ?? {}).map(
              ([track, version]) => (
                <SelectItem
                  key={`track:${track}`}
                  value={`track:${track}`}
                  className='ps-6'
                >
                  {track === defaultTrack
                    ? t`${track} (default, version ${version})`
                    : t`${track} (version ${version})`}
                </SelectItem>
              )
            )}
          </SelectGroup>
        )}
        {hasMultipleVersions && (
          <SelectGroup>
            <SelectLabel>
              <Trans>Version</Trans>
            </SelectLabel>
            {[...(versionData?.versions ?? [])].reverse().map((version) => (
              <SelectItem
                key={`version:${version}`}
                value={`version:${version}`}
                className='ps-6'
              >
                {version}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  )

  return (
    <div className='space-y-6'>
      <Section title={t`Version management`}>
        <div className='divide-y-0'>
          {isAdmin && (
            <FieldRow label={t`System default`}>
              <div className='w-full max-w-sm'>
                {renderVersionSelect(
                  systemValue,
                  handleSystemVersionChange,
                  setSystemVersion.isPending,
                  defaultTrack && versionData?.tracks?.[defaultTrack]
                    ? t`Default track (version ${versionData.tracks[defaultTrack]})`
                    : t`Default track`
                )}
              </div>
            </FieldRow>
          )}

          <FieldRow label={isAdmin ? t`Your version` : t`Preferred version`}>
            <div className='w-full max-w-sm'>
              {renderVersionSelect(
                userValue,
                handleUserVersionChange,
                setUserVersion.isPending,
                effectiveDefaultVersion
                  ? t`Default for all users (version ${effectiveDefaultVersion})`
                  : t`Default for all users`
              )}
            </div>
          </FieldRow>
        </div>
      </Section>
    </div>
  )
}

function PermissionsTab({
  appId,
  appName,
  isSelf,
}: {
  appId: string
  appName: string
  isSelf: boolean
}) {
  const { t } = useLingui()
  const { data, isLoading, error, refetch } = useAppPermissions(appId)
  const { data: catalog } = usePermissionCatalog()
  const setPermission = useSetPermission()
  const [grantDialogOpen, setGrantDialogOpen] = useState(false)
  const [revokingPermission, setRevokingPermission] = useState<string | null>(
    null
  )
  const [grantingPermission, setGrantingPermission] = useState<string | null>(
    null
  )
  // A restricted permission is granted only once the user confirms it.
  const [confirmGrant, setConfirmGrant] = useState<{
    permission: string
    name: string
  } | null>(null)

  const handleRevoke = async (permission: string) => {
    setRevokingPermission(permission)
    try {
      await toastAction(
        setPermission.mutateAsync({ app: appId, permission, enabled: false }),
        {
          loading: t`Revoking permission...`,
          success: t`Permission revoked`,
          error: (err) => getErrorMessage(err, t`Failed to revoke permission`),
        }
      )
    } catch {
      // toastAction already showed error
    } finally {
      setRevokingPermission(null)
    }
  }

  const handleGrant = async (permission: string) => {
    setGrantingPermission(permission)
    try {
      await toastAction(
        setPermission.mutateAsync({ app: appId, permission, enabled: true }),
        {
          loading: t`Granting permission...`,
          success: t`Permission granted`,
          error: (err) => getErrorMessage(err, t`Failed to grant permission`),
        }
      )
      setGrantDialogOpen(false)
      setConfirmGrant(null)
    } catch {
      // toastAction already showed error
    } finally {
      setGrantingPermission(null)
    }
  }

  const handleChoose = (p: {
    permission: string
    name: string
    restricted: boolean
  }) => {
    if (!p.restricted) {
      void handleGrant(p.permission)
      return
    }
    setGrantDialogOpen(false)
    setConfirmGrant({ permission: p.permission, name: p.name })
  }

  if (error) {
    return <GeneralError error={error} minimal mode='inline' reset={refetch} />
  }

  if (isLoading) {
    return (
      <div className='space-y-6'>
        <Skeleton className='h-48 w-full rounded-xl' />
      </div>
    )
  }

  const grantedPermissions = (data?.permissions ?? [])
    .filter((p) => p.granted && !p.permission.startsWith('_'))
    .sort((a, b) => naturalCompare(a.name, b.name))

  const grantedSet = new Set(grantedPermissions.map((p) => p.permission))
  const availablePermissions = (catalog?.permissions ?? [])
    .filter((p) => !grantedSet.has(p.permission))
    .sort((a, b) => naturalCompare(a.name, b.name))

  return (
    <Section
      title={t`Permissions`}
      description={
        grantedPermissions.length === 0
          ? t`No permissions granted to this app`
          : undefined
      }
      action={
        availablePermissions.length > 0 && (
          <ResponsiveDialog
            open={grantDialogOpen}
            onOpenChange={setGrantDialogOpen}
          >
            <ResponsiveDialogTrigger asChild>
              <Button variant='outline' size='sm'>
                <Plus className='me-1 h-4 w-4' />
                <Trans>Grant</Trans>
              </Button>
            </ResponsiveDialogTrigger>
            <ResponsiveDialogContent className='flex flex-col overflow-hidden data-[vaul-drawer-direction=bottom]:mt-4 data-[vaul-drawer-direction=bottom]:max-h-[calc(100dvh-1rem)] sm:max-w-lg'>
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>
                  <Trans>Grant permission</Trans>
                </ResponsiveDialogTitle>
              </ResponsiveDialogHeader>
              <div className='min-h-0 flex-1 space-y-2 overflow-y-auto py-1'>
                {availablePermissions.map((p) => (
                  <button
                    key={p.permission}
                    onClick={() => handleChoose(p)}
                    disabled={grantingPermission !== null}
                    className='hover:bg-hover flex w-full items-center justify-between rounded-lg border p-3.5 text-start text-sm transition-colors disabled:opacity-50'
                  >
                    <div className='flex items-center gap-3'>
                      {p.restricted ? (
                        <ShieldAlert className='text-destructive h-4 w-4' />
                      ) : (
                        <Shield className='text-primary h-4 w-4' />
                      )}
                      <span className='font-medium'>{p.name}</span>
                    </div>
                    {grantingPermission === p.permission ? (
                      <Loader2 className='h-4 w-4 animate-spin' />
                    ) : (
                      <span className='text-muted-foreground font-mono text-xs'>
                        {p.permission}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <ResponsiveDialogFooter className='border-t pt-3'>
                <ResponsiveDialogClose asChild>
                  <Button variant='outline'>
                    <Trans>Cancel</Trans>
                  </Button>
                </ResponsiveDialogClose>
              </ResponsiveDialogFooter>
            </ResponsiveDialogContent>
          </ResponsiveDialog>
        )
      }
    >
      <ConfirmDialog
        open={confirmGrant !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmGrant(null)
        }}
        title={t`Grant permission?`}
        desc={t`This will grant the "${confirmGrant?.name ?? ''}" permission to ${appName}.`}
        confirmText={t`Grant permission`}
        icon={<Check className='size-4' />}
        destructive
        handleConfirm={() => {
          if (confirmGrant) void handleGrant(confirmGrant.permission)
        }}
        isLoading={
          confirmGrant !== null &&
          grantingPermission === confirmGrant.permission
        }
      />
      <div className='space-y-2 divide-y-0'>
        {grantedPermissions.length > 0 ? (
          grantedPermissions.map((permission) => (
            <PermissionRow
              key={permission.permission}
              permission={permission}
              onRevoke={handleRevoke}
              isRevoking={revokingPermission === permission.permission}
              appName={appName}
              canRevoke={
                !(isSelf && permission.permission === 'permissions/write')
              }
            />
          ))
        ) : (
          <div className='py-8'>
            <EmptyState icon={Shield} title={t`No permissions granted`} />
          </div>
        )}
      </div>
    </Section>
  )
}

function PermissionRow({
  permission,
  onRevoke,
  isRevoking,
  appName,
  canRevoke,
}: {
  permission: Permission
  onRevoke: (permission: string) => void
  isRevoking: boolean
  appName: string
  canRevoke: boolean
}) {
  const { t } = useLingui()
  const [confirmOpen, setConfirmOpen] = useState(false)

  return (
    <div className='group hover:bg-hover/30 flex items-center justify-between rounded-lg border px-4 py-3 transition-colors'>
      <div className='flex items-center gap-3 text-sm'>
        {permission.restricted ? (
          <ShieldAlert className='text-destructive h-4 w-4' />
        ) : (
          <Shield className='text-primary h-4 w-4' />
        )}
        <div>
          <p className='font-medium'>{permission.name}</p>
        </div>
      </div>
      {canRevoke && (
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant='ghost'
                size='sm'
                loading={isRevoking}
                icon={<X className='h-4 w-4' />}
                onClick={() => setConfirmOpen(true)}
                className='text-muted-foreground h-8 w-8 p-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100'
              >
                <span className='sr-only'>
                  <Trans>Revoke</Trans>
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <Trans>Revoke</Trans>
            </TooltipContent>
          </Tooltip>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title={t`Revoke permission?`}
            desc={t`This will revoke the "${permission.name}" permission from ${appName}. The app may stop working correctly.`}
            confirmText={t`Revoke permission`}
            icon={<X className='size-4' />}
            destructive
            handleConfirm={() => onRevoke(permission.permission)}
            isLoading={isRevoking}
          />
        </>
      )}
    </div>
  )
}

function parseVersionValue(value: string): { version: string; track: string } {
  if (value === 'default') {
    return { version: '', track: '' }
  } else if (value.startsWith('track:')) {
    return { version: '', track: value.slice(6) }
  } else if (value.startsWith('version:')) {
    return { version: value.slice(8), track: '' }
  }
  return { version: '', track: '' }
}
