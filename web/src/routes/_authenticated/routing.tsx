// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, Outlet } from '@tanstack/react-router'
import { routingQuery } from '@/lib/queries'

export const Route = createFileRoute('/_authenticated/routing')({
  // The routing table, which all three routing pages read, asked for beside
  // the route's code. Not awaited.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(routingQuery())
  },
  component: () => <Outlet />,
})
