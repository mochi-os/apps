// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
// The queries the route loaders start, with the keys the hooks' writes
// refetch by. The loaders sit in the app's first file, so this file imports
// only the API calls: the hooks and their writes load with the pages.
import { queryOptions } from '@tanstack/react-query'
import { requestHelpers } from '@mochi/web'
import appsApi from '@/api/apps'
import endpoints from '@/api/endpoints'
import type { AppPermissions, PermissionCatalog } from '@/api/types/apps'

// How long an answer a route's loader asked for counts as fresh, in
// milliseconds. The loader starts a page's queries beside the route's code,
// and the page's hooks, mounting once that code arrives, take the answer
// while it is this fresh rather than ask again. Only that long, so a page
// opened later reads its data afresh, as it did before the loaders. Writes
// refetch whatever they change however fresh it is.
export const LOADED_FRESH = 3_000

export const appKeys = {
  all: () => ['apps'] as const,
  installed: () => ['apps', 'installed'] as const,
  market: () => ['apps', 'market'] as const,
  info: (id: string) => ['apps', 'info', id] as const,
  updates: () => ['apps', 'updates'] as const,
  routing: () => ['apps', 'routing'] as const,
  directory: (q: string) => ['apps', 'directory', q] as const,
}

interface VersionPref {
  version: string
  track: string
}

export interface AppVersionsResponse {
  versions: string[]
  tracks: Record<string, string>
  default_track: string
  user: VersionPref | null
  system: VersionPref | null
  administrator: boolean
  track: { warning: string }
}

// The installed apps, which the sidebar, the list and an app's page all read.
// Started by the layout's loader.
export function installedAppsQuery() {
  return queryOptions({
    queryKey: appKeys.installed(),
    queryFn: () => appsApi.listInstalled(),
    staleTime: LOADED_FRESH,
  })
}

// The apps on offer. Started by the list page's loader.
export function marketAppsQuery() {
  return queryOptions({
    queryKey: appKeys.market(),
    queryFn: () => appsApi.getMarket(),
    retry: false,
    staleTime: LOADED_FRESH,
  })
}

// Which app answers each class, service and path. Started by the routing
// pages' loader.
export function routingQuery() {
  return queryOptions({
    queryKey: appKeys.routing(),
    queryFn: () => appsApi.getRouting(),
    staleTime: LOADED_FRESH,
  })
}

// An app's versions, permissions and the permission catalog, which its page
// reads for its tabs. Started by that page's loader.
export function appVersionsQuery(appId: string | null) {
  return queryOptions({
    queryKey: ['app-versions', appId],
    queryFn: () =>
      requestHelpers.get<AppVersionsResponse>(endpoints.appVersions, {
        params: { app: appId },
      }),
    enabled: !!appId,
    staleTime: LOADED_FRESH,
  })
}

export function appPermissionsQuery(appId: string | null) {
  return queryOptions({
    queryKey: ['app-permissions', appId],
    queryFn: () =>
      requestHelpers.get<AppPermissions>(endpoints.permissions.list, {
        params: { app: appId },
      }),
    enabled: !!appId,
    staleTime: LOADED_FRESH,
  })
}

// The full catalog of permissions that exist, with their translated names and
// security levels. Source of truth lives in core; the grant dialog lists the
// catalog entries not yet granted to the app.
export function permissionCatalogQuery() {
  return queryOptions({
    queryKey: ['permission-catalog'],
    queryFn: () =>
      requestHelpers.get<PermissionCatalog>(endpoints.permissions.catalog),
    staleTime: LOADED_FRESH,
  })
}
