// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { requestHelpers } from '@mochi/web'
import endpoints from '@/api/endpoints'
import { appPermissionsQuery, permissionCatalogQuery } from '@/lib/queries'

const NO_TOAST = { mochi: { showGlobalErrorToast: false } } as const

export function useAppPermissions(appId: string | null) {
  return useQuery(appPermissionsQuery(appId))
}

// The full catalog of permissions that exist; see permissionCatalogQuery.
export function usePermissionCatalog() {
  return useQuery(permissionCatalogQuery())
}

export function useSetPermission() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { app: string; permission: string; enabled: boolean }) =>
      requestHelpers.post(
        endpoints.permissions.set,
        {
          app: data.app,
          permission: data.permission,
          enabled: data.enabled.toString(),
        },
        NO_TOAST
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['app-permissions', variables.app],
      })
    },
  })
}
