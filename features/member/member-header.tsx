'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useActionState, useEffect, useRef, useState } from 'react'
import { LayoutDashboard, LogOut, Ticket, TicketCheck, UserRound, Users } from 'lucide-react'
import { ThemeToggle } from '@/components/event/theme-toggle'
import { WorkspaceDialog, dialogCancel, dialogFooter, dialogForm, dialogSubmit } from '@/components/shared/workspace-dialog'
import { useEvent } from '@/providers/event-provider'
import { logout } from '@/services/supabase/auth-actions'

const destinations = [
  { label: 'Overview', href: '/member', icon: LayoutDashboard },
  { label: 'My Guests', href: '/member/guests', icon: Users },
  { label: 'My Invitations', href: '/member/invitations', icon: Ticket },
  { label: 'My Personal Invitation', href: '/member/invitations/personal', icon: TicketCheck },
  { label: 'Profile', href: '/member/profile', icon: UserRound },
]

function MemberNavigation() {
  const pathname = usePathname()
  const viewport = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLUListElement>(null)
  const active = useRef<HTMLAnchorElement>(null)
  const [edges, setEdges] = useState({ start: false, end: false })

  useEffect(() => {
    const scroller = viewport.current
    if (!scroller) return

    function updateEdges() {
      if (!scroller) return
      const start = scroller.scrollLeft > 2
      const end = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2
      setEdges((previous) => previous.start === start && previous.end === end ? previous : { start, end })
    }

    const observer = new ResizeObserver(updateEdges)
    observer.observe(scroller)
    if (track.current) observer.observe(track.current)
    scroller.addEventListener('scroll', updateEdges, { passive: true })
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', updateEdges)
    }
  }, [])

  useEffect(() => {
    const scroller = viewport.current
    const link = active.current
    if (!scroller || !link) return
    const view = scroller.getBoundingClientRect()
    const item = link.getBoundingClientRect()
    const inset = 12
    if (item.left < view.left + inset) {
      scroller.scrollBy({ left: item.left - view.left - inset })
    } else if (item.right > view.right - inset) {
      scroller.scrollBy({ left: item.right - view.right + inset })
    }
  }, [pathname])

  return <nav aria-label="Member navigation" className="relative mx-auto w-full min-w-0 max-w-6xl">
    <div ref={viewport} className="member-nav-scroll max-w-full snap-x snap-proximity overflow-x-auto overscroll-x-contain scroll-px-3 motion-safe:scroll-smooth">
      <ul ref={track} className="flex w-max min-w-full items-center gap-1 px-3 pb-2 sm:px-4">
        {destinations.map(({ href, label, icon: Icon }) => {
          const current = pathname === href
          return <li key={href} className="shrink-0 snap-start">
            <Link href={href} aria-current={current ? 'page' : undefined} ref={current ? active : undefined}
              className={`flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:pointer-fine:min-h-8 lg:pointer-fine:px-3 lg:pointer-fine:text-xs ${current ? 'bg-success/15 text-success' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
              <Icon size={16} aria-hidden="true" className="shrink-0 lg:pointer-fine:hidden"/>
              {label}
            </Link>
          </li>
        })}
      </ul>
    </div>
    {edges.start && <div aria-hidden="true" className="pointer-events-none absolute bottom-2 left-0 top-0 w-3 bg-gradient-to-r from-background to-transparent"/>}
    {edges.end && <div aria-hidden="true" className="pointer-events-none absolute bottom-2 right-0 top-0 w-3 bg-gradient-to-l from-background to-transparent"/>}
  </nav>
}

function MemberLogout() {
  const [open, setOpen] = useState(false)
  const [feedback, action, pending] = useActionState(logout, {})
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  return <>
    <button ref={trigger} type="button" aria-label="Log out" title="Log out" onClick={() => setOpen(true)}
      className="flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:w-auto lg:gap-2 lg:border lg:border-border lg:px-3">
      <LogOut size={17} aria-hidden="true"/>
      <span className="hidden text-xs lg:inline">Log out</span>
    </button>
    {open && <WorkspaceDialog title="Log out of the member portal?" description="You can sign in again when you’re ready."
      onClose={() => setOpen(false)} pending={pending} initialFocus={cancel} finalFocus={trigger} width="max-w-sm">
      <form action={action} className={dialogForm}>
        {feedback.error && <p role="alert" className="text-xs text-destructive">{feedback.error}</p>}
        <div className={dialogFooter}>
          <button ref={cancel} type="button" disabled={pending} onClick={() => setOpen(false)} className={dialogCancel}>Cancel</button>
          <button type="submit" disabled={pending} className={dialogSubmit}>{pending ? 'Logging out…' : 'Log out'}</button>
        </div>
      </form>
    </WorkspaceDialog>}
  </>
}

export function MemberHeader() {
  const { currentUser } = useEvent()
  return <header className="sticky top-0 z-20 min-w-0 border-b border-border bg-background shadow-sm">
    <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-1.5 sm:px-4 lg:py-3">
      <Link href="/member" className="flex min-w-0 items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-ring sm:gap-3">
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full border border-accent font-serif text-sm text-accent">EA</span>
        <span className="text-[10px] font-semibold uppercase leading-[1.4] tracking-[.1em] sm:leading-4">Egbe Ajiroba<br/>Adimula Ile Ijesa</span>
      </Link>
      <div className="flex shrink-0 items-center gap-0.5 lg:gap-2">
        <ThemeToggle className="min-h-11 min-w-11 justify-center text-muted-foreground opacity-100 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&>span]:hidden lg:[&>span]:inline"/>
        <MemberLogout/>
      </div>
    </div>
    {currentUser.role === 'administrator' && <Link href="/dashboard" className="block py-2 text-center text-sm font-semibold hover:underline">Admin Dashboard</Link>}
    <MemberNavigation/>
  </header>
}
