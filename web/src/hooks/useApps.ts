// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TransferProgress } from '@mochi/web'
import appsApi from '@/api/apps'
import type { Update } from '@/api/types/apps'

const appKeys = {
  all: () => ['apps'] as const,
  installed: () => ['apps', 'installed'] as const,
  market: () => ['apps', 'market'] as const,
  info: (id: string) => ['apps', 'info', id] as const,
  updates: () => ['apps', 'updates'] as const,
  routing: () => ['apps', 'routing'] as const,
  directory: (q: string) => ['apps', 'directory', q] as const,
}

export const useInstalledAppsQuery = () =>
  useQuery({
    queryKey: appKeys.installed(),
    queryFn: () => appsApi.listInstalled(),
  })

export const useMarketAppsQuery = () =>
  useQuery({
    queryKey: appKeys.market(),
    queryFn: () => appsApi.getMarket(),
    retry: false,
  })

export const useAppInfoQuery = (id: string | null) =>
  useQuery({
    queryKey: appKeys.info(id ?? ''),
    queryFn: () => appsApi.getInfo(id!),
    enabled: !!id,
  })

// enabled: whether the user may upgrade, as the list answers install.allowed;
// nothing is on offer to one who may not.
export const useUpdatesQuery = (enabled: boolean) =>
  useQuery({
    queryKey: appKeys.updates(),
    queryFn: () => appsApi.getUpdates(),
    retry: false,
    enabled,
  })

export const useInstallFromPublisherMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: string }) =>
      appsApi.installFromPublisher(id, version),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appKeys.all() })
    },
  })
}

export const useInstallFromFileMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      file,
      app,
      onProgress,
    }: {
      file: File
      app?: string
      onProgress?: (event: TransferProgress) => void
    }) => appsApi.installFromFile(file, app, onProgress),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: appKeys.all() })
      if (variables.app) {
        queryClient.invalidateQueries({
          queryKey: ['app-versions', variables.app],
        })
      }
    },
  })
}

export const useDirectorySearchQuery = (query: string) =>
  useQuery({
    queryKey: appKeys.directory(query),
    queryFn: () => appsApi.searchDirectory(query),
    enabled: query.trim().length >= 2,
  })

export const useInstallByIdMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string }) => appsApi.installById(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appKeys.all() })
    },
  })
}

export const useUpgradeMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: string }) =>
      appsApi.upgrade(id, version),
    onSuccess: (_data, variables) => {
      // /apps/-/updates is slow (sequential P2P round-trips per app), so a
      // naive invalidate races a minute-long fetch whose snapshot pre-dates the
      // upgrade. Drop the upgraded app from the cached list instead.
      queryClient.setQueryData<{ updates: Update[] }>(
        appKeys.updates(),
        (old) => {
          if (!old?.updates) return old
          return {
            ...old,
            updates: old.updates.filter((u) => u.id !== variables.id),
          }
        }
      )
      queryClient.invalidateQueries({ queryKey: appKeys.installed() })
    },
  })
}

export const useCleanupMutation = () => {
  return useMutation({
    mutationFn: () => appsApi.cleanup(),
  })
}

export const useRemoveMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string }) => appsApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appKeys.all() })
    },
  })
}

export const useRoutingQuery = () =>
  useQuery({
    queryKey: appKeys.routing(),
    queryFn: () => appsApi.getRouting(),
  })

export const useSetUserRoutingMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      type,
      name,
      app,
    }: {
      type: 'class' | 'service' | 'path'
      name: string
      app: string
    }) => appsApi.setUserRouting(type, name, app),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appKeys.routing() })
    },
  })
}

export const useSetSystemRoutingMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      type,
      name,
      app,
    }: {
      type: 'class' | 'service' | 'path'
      name: string
      app: string
    }) => appsApi.setSystemRouting(type, name, app),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appKeys.routing() })
    },
  })
}
