'use client'

import { Dialog } from '@base-ui/react/dialog'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const dialogFooter = 'flex flex-wrap justify-end gap-2 border-t border-border pt-3'
export const dialogForm = 'flex flex-col gap-3 p-4 sm:p-5'
export const dialogCancel = 'h-9 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted disabled:opacity-50'
const dialogAction = 'h-9 rounded-md px-4 text-xs font-semibold disabled:opacity-50'
export const dialogSubmit = `${dialogAction} bg-primary text-primary-foreground hover:bg-primary/90`
export const dialogDanger = `${dialogAction} bg-danger text-danger-foreground hover:bg-danger/90`

export function WorkspaceDialog({ title, description, children, onClose, pending, width = 'max-w-md', initialFocus, finalFocus, preview = false }: {
  title: string
  description?: string
  children: ReactNode
  onClose: () => void
  pending?: boolean
  preview?: boolean
  width?: string
  initialFocus?: Dialog.Popup.Props['initialFocus']
  finalFocus?: Dialog.Popup.Props['finalFocus']
}) {
  return <Dialog.Root open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/50"/>
      <Dialog.Popup
        initialFocus={initialFocus}
        finalFocus={finalFocus}
        className={cn('fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-xl border border-border bg-card text-card-foreground shadow-xl outline-none', preview && 'flex flex-col overflow-hidden', width)}
      >
        <header className="shrink-0 border-b border-border px-4 py-3 sm:px-5">
          <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
          {description && <Dialog.Description className="mt-1 text-xs text-muted-foreground">{description}</Dialog.Description>}
        </header>
        {children}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>
}
