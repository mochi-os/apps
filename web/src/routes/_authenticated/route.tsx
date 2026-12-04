// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { useAuthStore } from '@mochi/web'
import { installedAppsQuery } from '@/lib/queries'
import { AppsLayout } from '@/components/layout/apps-layout'

export const Route = createFileRoute('/_authenticated')({
  beforeLoad: async () => {
    const store = useAuthStore.getState()
    if (!store.isInitialized) {
      await store.initialize()
    }
  },
  // The installed apps, which the sidebar and every page read, asked for beside
  // the route's code rather than once the layout has mounted. Not awaited: the
  // hooks join it. The updates wait for the layout: they are asked for only
  // when the installed list says the user may install.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(installedAppsQuery())
  },
  component: AppsLayout,
})
