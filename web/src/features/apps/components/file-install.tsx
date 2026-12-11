// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  Button,
  ResponsiveDialog,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  getErrorMessage,
  toastAction,
  UploadProgress,
  useUploadProgress,
} from '@mochi/web'
import { Download } from 'lucide-react'
import { useInstallFromFileMutation } from '@/hooks/useApps'

// Installing an app from a .zip the administrator picks: a hidden file input,
// opened by choose(), and the dialog that uploads the chosen file. With app,
// the package is installed as a new version of that app, one this account
// installed from a file before.
export function useFileInstall(app?: string) {
  const { t } = useLingui()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const mutation = useInstallFromFileMutation()
  const { progress, upload } = useUploadProgress()

  const handleSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0]
    if (chosen) setFile(chosen)
    // Reset input so same file can be selected again
    e.target.value = ''
  }

  const handleInstall = async () => {
    if (!file) return
    try {
      await toastAction(
        upload((onProgress) => mutation.mutateAsync({ file, app, onProgress })),
        {
          loading: t`Installing...`,
          success: (data) =>
            app
              ? t`Version ${data.version} installed`
              : t`App installed successfully`,
          error: (err) => getErrorMessage(err, t`Could not install app.`),
        }
      )
      setFile(null)
    } catch {
      // toastAction already showed error
    }
  }

  const element = (
    <>
      <input
        type='file'
        ref={input}
        onChange={handleSelect}
        accept='.zip'
        className='hidden'
      />
      <ResponsiveDialog
        open={!!file}
        onOpenChange={(open) => {
          if (!open) setFile(null)
        }}
      >
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              {app ? (
                <Trans>Install new version from file</Trans>
              ) : (
                <Trans>Install from file</Trans>
              )}
            </ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <div className='py-4'>
            <p className='text-sm'>
              <span className='font-medium'>
                <Trans>File:</Trans>
              </span>{' '}
              {file?.name}
            </p>
          </div>
          <UploadProgress progress={progress} className='pt-2' />
          <ResponsiveDialogFooter>
            <ResponsiveDialogClose asChild>
              <Button variant='outline'>
                <Trans>Cancel</Trans>
              </Button>
            </ResponsiveDialogClose>
            <Button
              onClick={handleInstall}
              loading={mutation.isPending}
              icon={<Download className='size-4' />}
            >
              <Trans>Install</Trans>
            </Button>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )

  return { choose: () => input.current?.click(), element }
}
