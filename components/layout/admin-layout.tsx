'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { LayoutDashboard, LogOut, Menu, ScanLine, Settings, ShieldCheck, Ticket, Users, UsersRound, X, ClipboardList } from 'lucide-react'
import { ThemeToggle } from '@/components/event/theme-toggle'
import { useEvent } from '@/providers/event-provider'
import { routeForRole } from '@/lib/event'
import { SignOutButton } from '@/features/auth/sign-out-button'

const links = [
  { label: 'Member Portal', href: '/member', group: 'Overview', icon: Ticket, roles: ['administrator'] },
  { label: 'Dashboard', href: '/dashboard', group: 'Overview', icon: LayoutDashboard, roles: ['administrator'] },
  { label: 'Association Members', href: '/dashboard/members', group: 'Management', icon: UsersRound, roles: ['administrator', 'registration_officer'] },
  { label: 'Guests', href: '/dashboard/guests', group: 'Management', icon: Users, roles: ['administrator'] },
  { label: 'Invitations', href: '/dashboard/invitations', group: 'Management', icon: Ticket, roles: ['administrator'] },
  { label: 'Scan Invitation', href: '/check-in', group: 'Entrance Management', icon: ScanLine, roles: ['administrator', 'verification_officer'] },
  { label: 'Attendance', href: '/dashboard/attendance', group: 'Entrance Management', icon: ShieldCheck, roles: ['administrator'] },
  { label: 'Users', href: '/dashboard/users', group: 'Administration', icon: Users, roles: ['administrator'] },
  { label: 'Audit Logs', href: '/dashboard/audit-logs', group: 'Administration', icon: ClipboardList, roles: ['administrator'] },
  { label: 'Settings', href: '/dashboard/settings', group: 'Administration', icon: Settings, roles: ['administrator'] },
] as const

export function AdminLayout({ children, title }: { children: React.ReactNode; title: string }) {
  const { currentUser } = useEvent()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const permitted = links.filter((item) => (item.href !== '/member' || currentUser.memberId) && (item.roles as readonly string[]).includes(currentUser.role))
  return <div className="min-h-screen bg-muted/30 text-foreground"><aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-card lg:flex"><Link href={routeForRole(currentUser.role)} className="flex items-center gap-3 border-b border-border px-5 py-4"><span className="flex size-9 items-center justify-center rounded-full border border-accent font-serif text-sm text-accent">EA</span><span className="text-[10px] font-semibold uppercase leading-4 tracking-[.12em]">Egbe Ajiroba<br/>Adimula Ile Ijesa</span></Link><div className="flex-1 overflow-y-auto px-3 py-4">{['Overview', 'Management', 'Entrance Management', 'Administration'].map((group) => <div key={group} className="mb-5"><p className="mb-1.5 px-2 text-[9px] font-semibold uppercase tracking-[.16em] text-muted-foreground">{group}</p><nav className="flex flex-col gap-0.5">{permitted.filter((item) => item.group === group).map(({ label, href, icon: Icon }) => <Link key={href} href={href} className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium ${pathname === href || (href !== '/dashboard' && pathname.startsWith(href)) ? 'bg-success/10 text-success' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon size={15}/>{label}</Link>)}</nav></div>)}</div><div className="border-t border-border p-3"><div className="flex items-center justify-between px-2 py-2"><div><p className="text-xs font-semibold">{currentUser.name}</p><p className="text-[10px] capitalize text-muted-foreground">{currentUser.role.replaceAll('_', ' ')}</p></div><SignOutButton className="rounded-md p-2 text-muted-foreground hover:bg-muted"><LogOut size={15}/></SignOutButton></div></div></aside><div className="lg:pl-60"><header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur sm:px-6"><div className="flex items-center gap-3"><button aria-label="Open navigation" onClick={() => setOpen(true)} className="rounded-md p-2 hover:bg-muted lg:hidden"><Menu size={17}/></button><span className="text-xs text-muted-foreground">Iwude 2026</span><span className="text-muted-foreground">/</span><span className="text-sm font-medium">{title}</span></div><div className="flex items-center gap-3"><span className="hidden text-[10px] capitalize text-muted-foreground sm:block">{currentUser.role.replaceAll('_', ' ')}</span><ThemeToggle/></div></header><main className="mx-auto min-w-0 max-w-[1400px] p-4 sm:p-6">{children}</main></div>{open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)}><aside onClick={(event) => event.stopPropagation()} className="flex h-full w-72 flex-col bg-card p-4"><div className="flex items-center justify-between pb-4"><span className="text-sm font-semibold">Event navigation</span><button onClick={() => setOpen(false)} aria-label="Close navigation"><X size={18}/></button></div><nav className="flex flex-col gap-1">{permitted.map(({ label, href, icon: Icon }) => <Link key={href} onClick={() => setOpen(false)} href={href} className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm ${pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/")) ? "bg-success/10 text-success" : "hover:bg-muted"}`}><Icon size={16}/>{label}</Link>)}</nav><SignOutButton className="mt-4 rounded-md border border-border px-3 py-2 text-left text-sm">Sign out</SignOutButton></aside></div>}</div>
}
