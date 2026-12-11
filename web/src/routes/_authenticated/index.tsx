// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { marketAppsQuery } from '@/lib/queries'
import { Apps } from '@/features/apps'

export const Route = createFileRoute('/_authenticated/')({
  // The apps on offer, asked for beside the route's code. Not awaited.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(marketAppsQuery())
  },
  component: Apps,
})
