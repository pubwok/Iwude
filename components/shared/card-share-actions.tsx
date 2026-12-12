'use client'

import type { ReactNode } from 'react'

export const shareButton = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50'
export const primaryShareButton = 'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring sm:w-auto'

export function CardShareActions({ children, inDialog = false }: { children: ReactNode; inDialog?: boolean }) {
  return <div className={`${inDialog ? 'shrink-0' : 'sticky bottom-0 z-10 print:hidden'} border-t border-border bg-card px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4`}>
    {children}
  </div>
}
