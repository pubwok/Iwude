'use client'

import Link from 'next/link'
import { Fragment, useRef, useState } from 'react'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuLinkItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { WorkspaceDialog, dialogCancel, dialogFooter, dialogForm, dialogDanger } from './workspace-dialog'

type ActionBase = { label: string; icon: LucideIcon; disabled?: boolean; destructive?: boolean }
export type RowAction = ActionBase & (
  | { href: string }
  | { run: () => void; opensDialog?: boolean }
  | { confirm: { description: string; run: () => Promise<void> } }
)
export type ActionGroup = { label?: string; items: (RowAction | false | null | undefined)[] }

export function RowActions({ name, groups }: { name: string; groups: ActionGroup[] }) {
  const [confirmation, setConfirmation] = useState<(ActionBase & { confirm: { description: string; run: () => Promise<void> } }) | null>(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const inFlight = useRef(false)
  const afterClose = useRef<(() => void) | null>(null)
  const scrollRegion = useRef<HTMLElement | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const visible = groups.map((group) => ({ ...group, items: group.items.filter((item): item is RowAction => Boolean(item)) })).filter((group) => group.items.length)
  if (!visible.length && !confirmation) return null

  async function confirm() {
    if (!confirmation || inFlight.current) return
    inFlight.current = true
    setSubmitting(true)
    setError('')
    try {
      await confirmation.confirm.run()
      setConfirmation(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to complete this action.')
    } finally {
      inFlight.current = false
      setSubmitting(false)
    }
  }

  return <div className="flex justify-end">
    <DropdownMenu modal={false} onOpenChangeComplete={(open) => {
      if (open) return
      const next = afterClose.current
      afterClose.current = null
      next?.()
    }}>
      <DropdownMenuTrigger ref={trigger} render={<Button size="icon" variant="ghost"/>} aria-label={`Actions for ${name}`}>
        <Ellipsis aria-hidden="true"/>
      </DropdownMenuTrigger>
      <DropdownMenuContent finalFocus={trigger}>
        {visible.map((group, index) => <Fragment key={group.label ?? index}>
          {index > 0 && <DropdownMenuSeparator/>}
          <DropdownMenuGroup>
            {group.label && <DropdownMenuLabel className="px-2 py-1 text-[10px] font-semibold text-muted-foreground">{group.label}</DropdownMenuLabel>}
            {group.items.map((item) => {
              const Icon = item.icon
              const content = <><Icon aria-hidden="true"/>{item.label}</>
              if ('href' in item && !item.disabled) {
                return <DropdownMenuLinkItem key={item.label} render={<Link href={item.href}/>}>{content}</DropdownMenuLinkItem>
              }
              return <DropdownMenuItem key={item.label} disabled={item.disabled} className={('confirm' in item || item.destructive) ? 'text-destructive data-highlighted:bg-destructive/10' : undefined} onClick={() => {
                if ('confirm' in item) {
                  afterClose.current = () => {
                    scrollRegion.current = trigger.current?.closest<HTMLElement>('[role="region"]') ?? null
                    setError('')
                    setConfirmation(item)
                  }
                } else if ('run' in item) {
                  if (item.opensDialog) afterClose.current = item.run
                  else item.run()
                }
              }}>{content}</DropdownMenuItem>
            })}
          </DropdownMenuGroup>
        </Fragment>)}
      </DropdownMenuContent>
    </DropdownMenu>
    {confirmation && <WorkspaceDialog title={confirmation.label} description={confirmation.confirm.description} onClose={() => setConfirmation(null)} pending={submitting} width="max-w-sm" initialFocus={cancel} finalFocus={() => trigger.current ?? scrollRegion.current}>
      <div className={dialogForm}>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <div className={dialogFooter}>
          <button ref={cancel} type="button" disabled={submitting} onClick={() => setConfirmation(null)} className={`${dialogCancel} text-destructive hover:bg-destructive/10`}>Cancel</button>
          <button type="button" disabled={submitting} onClick={confirm} className={dialogDanger}>{submitting ? 'Working…' : confirmation.label}</button>
        </div>
      </div>
    </WorkspaceDialog>}
  </div>
}
