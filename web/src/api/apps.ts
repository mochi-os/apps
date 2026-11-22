// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { requestHelpers, type TransferProgress } from '@mochi/web'
import endpoints from '@/api/endpoints'
import type {
  InstalledApp,
  MarketApp,
  AppInfo,
  Track,
  Update,
} from '@/api/types/apps'

const NO_TOAST = { mochi: { showGlobalErrorToast: false } } as const

interface InstalledApps {
  installed: InstalledApp[]
  development: InstalledApp[]
  install: { allowed: boolean }
  administrator: boolean
}

const listInstalledApps = async (): Promise<InstalledApps> => {
  const response = await requestHelpers.get<InstalledApps>(endpoints.apps.list)
  return response
}

const getMarketApps = async (): Promise<MarketApp[]> => {
  const response = await requestHelpers.get<{ apps: MarketApp[] }>(
    endpoints.apps.market
  )
  return response.apps
}

const getAppInfo = async (
  id: string
): Promise<{
  app: AppInfo
  fingerprint: string
  tracks: Track[]
}> => {
  const response = await requestHelpers.get<{
    app: AppInfo
    fingerprint: string
    tracks: Track[]
  }>(endpoints.apps.information, { params: { id } })
  return response
}

const installFromPublisher = async (
  id: string,
  version: string
): Promise<{ installed: boolean; id: string; version: string }> => {
  const response = await requestHelpers.post<{
    installed: boolean
    id: string
    version: string
  }>(endpoints.apps.installPublisher, { id, version })
  return response
}

// app names an app this account installed from a file, to install the
// package as a new version of it rather than as a new app.
const installFromFile = async (
  file: File,
  app?: string,
  onProgress?: (event: TransferProgress) => void
): Promise<{ installed: boolean; id: string; version: string }> => {
  const formData = new FormData()
  formData.append('file', file, file.name)
  if (app) formData.append('app', app)
  const response = await requestHelpers.post<{
    installed: boolean
    id: string
    version: string
  }>(endpoints.apps.installFile, formData, {
    ...NO_TOAST,
    onUploadProgress: onProgress,
  })
  return response
}

const installById = async (
  id: string
): Promise<{
  installed: boolean
  id: string
  version: string
  name: string
}> => {
  const response = await requestHelpers.post<{
    installed: boolean
    id: string
    version: string
    name: string
  }>(endpoints.apps.installId, { id })
  return response
}

export interface DirectoryApp {
  id: string
  name: string
  fingerprint: string
}

const searchDirectory = async (q: string): Promise<DirectoryApp[]> => {
  const response = await requestHelpers.get<{ apps: DirectoryApp[] }>(
    endpoints.apps.directorySearch,
    { params: { q } }
  )
  return response.apps
}

const getUpdates = async (): Promise<{ updates: Update[] }> => {
  const response = await requestHelpers.get<{ updates: Update[] }>(
    endpoints.apps.updates
  )
  return response
}

const upgrade = async (
  id: string,
  version: string
): Promise<{ upgraded: boolean; id: string; version: string }> => {
  const response = await requestHelpers.post<{
    upgraded: boolean
    id: string
    version: string
  }>(endpoints.apps.upgrade, { id, version })
  return response
}

const cleanup = async (): Promise<{ removed: number }> => {
  const response = await requestHelpers.post<{ removed: number }>(
    endpoints.cleanup,
    undefined,
    NO_TOAST
  )
  return response
}

const remove = async (
  id: string
): Promise<{ removed: boolean; id: string }> => {
  const response = await requestHelpers.post<{ removed: boolean; id: string }>(
    endpoints.remove,
    { id },
    NO_TOAST
  )
  return response
}

// Routing types
export interface RoutingApp {
  id: string
  name: string
  development: boolean
}

export interface RoutingResource {
  apps: RoutingApp[]
  system: string
  user: string
}

interface RoutingData {
  classes: Record<string, RoutingResource>
  services: Record<string, RoutingResource>
  paths: Record<string, RoutingResource>
  administrator: boolean
}

const getRouting = async (): Promise<RoutingData> => {
  const response = await requestHelpers.get<RoutingData>(endpoints.routing)
  return response
}

const setUserRouting = async (
  type: 'class' | 'service' | 'path',
  name: string,
  app: string
): Promise<{ ok: boolean }> => {
  const response = await requestHelpers.post<{ ok: boolean }>(
    endpoints.routingSet,
    { type, name, app },
    NO_TOAST
  )
  return response
}

const setSystemRouting = async (
  type: 'class' | 'service' | 'path',
  name: string,
  app: string
): Promise<{ ok: boolean }> => {
  const response = await requestHelpers.post<{ ok: boolean }>(
    endpoints.systemRoutingSet,
    { type, name, app },
    NO_TOAST
  )
  return response
}

const appsApi = {
  listInstalled: listInstalledApps,
  getMarket: getMarketApps,
  getInfo: getAppInfo,
  installFromPublisher,
  installFromFile,
  installById,
  searchDirectory,
  getUpdates,
  upgrade,
  cleanup,
  remove,
  getRouting,
  setUserRouting,
  setSystemRouting,
}

export default appsApi
