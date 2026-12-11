// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.

export interface InstalledApp {
  id: string
  name: string
  // The version this user runs, resolved through their own or the system
  // preference; `latest` is the newest version on disk.
  active: string
  latest: string
  fingerprint: string
  user?: { track: string }
  classes?: string[]
  services?: string[]
  paths?: string[]
  // Answered to an administrator only: whether the app may be removed, and
  // whether this account installed it from a file, so a new version may be.
  removable?: boolean
  uploaded?: boolean
}

export interface Update {
  id: string
  name: string
  current: string
  available: string
}

export interface MarketApp {
  id: string
  name: string
  blurb: string
}

export interface AppInfo {
  id: string
  name: string
  default_track: string
}

export interface Track {
  track: string
  version: string
}

export interface Permission {
  permission: string
  name: string
  granted: boolean
  restricted: boolean
  admin: boolean
}

export interface AppPermissions {
  permissions: Permission[]
}

// One entry of the full permission catalog returned by /apps/-/permissions/catalog.
// The catalog is the source of truth for which permissions exist, their
// translated names, and their security levels.
interface PermissionCatalogEntry {
  permission: string
  name: string
  restricted: boolean
  admin: boolean
}

export interface PermissionCatalog {
  permissions: PermissionCatalogEntry[]
}
