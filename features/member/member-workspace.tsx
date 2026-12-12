'use client'

import Link from 'next/link'
import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { ArrowRight, Plus, TicketX, Share2 } from 'lucide-react'
import { InvitationCard } from '@/components/shared/invitation-card'
import { useEvent } from '@/providers/event-provider'
import { invitationName, memberName } from '@/lib/event'

import { RowActions, type ActionGroup } from '@/components/shared/row-actions'
import { RecordsTable, StatusBadge, TableReference } from '@/components/shared/records-table'
import { WorkspaceDialog, dialogCancel, dialogFooter, dialogForm, dialogSubmit } from '@/components/shared/workspace-dialog'
import type { Invitation } from '@/types/domain'

const guestSchema = z.object({ title: z.string(), fullName: z.string().trim().min(1, 'Enter the guest’s full name.').max(120), phone: z.string().max(24), email: z.union([z.literal(''), z.string().email('Enter a valid email address.')]) })
type GuestForm = z.infer<typeof guestSchema>

export function MemberWorkspace() {
  const { state, currentUser, update, pending } = useEvent()
  const pathname = usePathname()
  const [dialog, setDialog] = useState(false)
  const [preview, setPreview] = useState<{ id: string; created?: boolean }>()
  const [notice, setNotice] = useState({ message: '', error: false })
  const member = state.members.find((item) => item.id === currentUser.memberId)
  const form = useForm<GuestForm>({ resolver: zodResolver(guestSchema), defaultValues: { title: '', fullName: '', phone: '', email: '' } })
  if (!member) return <p role="alert" className="p-8 text-center text-sm text-destructive">Your member record is unavailable.</p>
  const myGuests = state.guests.filter((guest) => guest.memberId === member.id)
  const myInvitations = state.invitations.filter((invitation) => invitation.memberId === member.id)
  const personal = myInvitations.find((invitation) => invitation.type === 'member')
  const guestInvitation = (guestId: string) => myInvitations.find((invitation) => invitation.guestId === guestId)
  const checkIns = state.checkIns.filter((checkIn) => !checkIn.reversedAt && myInvitations.some((invitation) => invitation.id === checkIn.invitationId))
  const remaining = member.allocation - member.consumedSlots
  const showNotice = (message: string, error = false) => setNotice({ message, error })
  const submitGuest = form.handleSubmit(async (values) => {
    try { const id = await update('issueGuest', { ...values, id: member.id }); if (id) setPreview({ id, created: true }); setDialog(false); form.reset(); showNotice('Guest added. Their personal invitation is ready to share.') }
    catch (error) { showNotice(error instanceof Error ? error.message : 'Unable to invite guest.', true) }
  })
  const newInvitation = myInvitations.find((invitation) => invitation.id === preview?.id)
  const invitationTarget = personal
  const guestInvitations = myInvitations.filter((invitation) => invitation.type === 'guest')
  function openGuestDialog() {
    setNotice({ message: '', error: false })
    setDialog(true)
  }

  function invitationActions(invitation: Invitation, name: string): ActionGroup[] {
    const active = invitation.status === 'active'
    const admitted = checkIns.some((item) => item.invitationId === invitation.id)
    return [
      { items: [
        { label: 'View and share invitation', icon: Share2, opensDialog: true, run: () => setPreview({ id: invitation.id }) },
      ] },
      { items: [active && !admitted && {
        label: 'Cancel invitation', icon: TicketX, disabled: pending, confirm: {
          description: `Cancel the invitation for ${name}? This restores one guest slot.`,
          run: async () => { await update('cancelInvitation', { id: invitation.id }); showNotice('Invitation cancelled and one slot restored.') },
        },
      }] },
    ]
  }

  return <div className="min-w-0 bg-background text-foreground"><main className="mx-auto max-w-6xl px-4 py-6 sm:py-8"><div className="mb-6"><p className="text-xs text-muted-foreground">{state.event.name} · Member portal</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">{memberName(member)}</h1><p className="mt-1 text-xs text-muted-foreground">Member reference {member.reference}</p></div>{notice.message && <p role={notice.error ? "alert" : "status"} className={`mb-4 rounded-md border border-border bg-card px-3 py-2 text-sm ${notice.error ? "text-destructive" : "text-success"}`}>{notice.message}</p>}
    {newInvitation && <WorkspaceDialog preview title={preview?.created ? 'Guest invitation created' : 'Guest invitation'} width="max-w-2xl" onClose={() => setPreview(undefined)}>
      <InvitationCard key={newInvitation.id} state={state} invitation={newInvitation} onClose={() => setPreview(undefined)}/>
    </WorkspaceDialog>}
    {pathname === '/member' && <><div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[['Allocated invitations', member.allocation], ['Invitations issued', member.consumedSlots], ['Remaining slots', remaining], ['Guests checked in', checkIns.filter((item) => state.invitations.find((invitation) => invitation.id === item.invitationId)?.type === 'guest').length]].map(([label, value]) => <article key={String(label)} className="rounded-lg border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></article>)}</div><section className="mt-4 rounded-lg border border-border bg-card p-4"><div className="flex items-center justify-between text-xs"><span>Invitation usage</span><span className="text-muted-foreground">{member.consumedSlots} of {member.allocation} used</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${member.allocation ? member.consumedSlots / member.allocation * 100 : 0}%` }}/></div><div className="mt-4 flex flex-wrap items-center gap-3"><button disabled={pending || remaining <= 0} onClick={openGuestDialog} className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"><Plus size={14}/>Invite guest</button>{remaining <= 0 && <p className="text-xs text-muted-foreground">You have exhausted your invitation allocation. Please contact the planning committee for additional invitation slots.</p>}</div></section><div className="mt-4 grid gap-4 lg:grid-cols-2"><section className="rounded-lg border border-border bg-card"><div className="flex justify-between border-b border-border px-4 py-3"><div><h2 className="text-sm font-semibold">Recent guests</h2><p className="text-xs text-muted-foreground">Your invited guests only</p></div><Link href="/member/guests" className="rounded-sm text-xs font-medium text-success underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">View all</Link></div>{myGuests.slice(-4).reverse().map((guest) => <div key={guest.id} className="flex justify-between gap-3 border-b border-border/70 px-4 py-3 last:border-0"><div><p className="text-sm font-medium">{guest.title} {guest.fullName}</p><TableReference value={guestInvitation(guest.id)?.reference}/></div><StatusBadge status={guestInvitation(guest.id)?.status}/></div>)}{!myGuests.length && <p className="p-5 text-sm text-muted-foreground">No guests invited yet.</p>}</section><section className="rounded-lg border border-border bg-card p-4"><div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold">Your personal invitation</h2><p className="text-xs text-muted-foreground">Does not use a guest allocation</p></div><Link href="/member/invitations/personal" className="rounded-sm text-xs font-medium text-success underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">View</Link></div>{personal && <div className="mt-3 rounded-md bg-secondary p-3"><p className="break-all font-mono text-sm text-success">{personal.reference}</p><p className="mt-1 text-xs text-muted-foreground">Member invitation · separate from your guest slots</p></div>}</section></div></>}
    {pathname === '/member/guests' && <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div><h2 className="text-sm font-semibold">My guests</h2><p className="text-xs text-muted-foreground">Private to your member account</p></div>
        <button disabled={pending || remaining <= 0} onClick={openGuestDialog} className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50"><Plus size={14}/>Invite guest</button>
      </div>
      <RecordsTable label="My guests" columns={['Guest','Phone','Invitation reference','Invitation status','Date invited','Attendance']} actions className="min-w-[660px]" empty={!myGuests.length ? 'You haven’t invited any guests yet.' : undefined}>
        {myGuests.map((guest) => {
          const invitation = guestInvitation(guest.id)
          const admitted = checkIns.some((item) => item.invitationId === invitation?.id)
          return <tr key={guest.id}>
            <td className="font-medium">{guest.title} {guest.fullName}</td><td className="whitespace-nowrap">{guest.phone ?? '—'}</td><td><TableReference value={invitation?.reference}/></td><td><StatusBadge status={invitation?.status}/></td>
            <td className="whitespace-nowrap">{new Date(guest.invitedAt).toLocaleDateString()}</td><td><StatusBadge status={admitted ? 'checked in' : invitation?.status === 'revoked' ? 'revoked' : 'expected'}/></td>
            <td className="row-actions-cell">{invitation && <RowActions name={guest.fullName} groups={invitationActions(invitation, guest.fullName)}/>}</td>
          </tr>
        })}
      </RecordsTable>
    </section>}
    {pathname === '/member/invitations' && <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <div className="border-b border-border p-4"><h2 className="text-sm font-semibold">My invitations</h2><p className="text-xs text-muted-foreground">Guest invitations issued from your allocation</p></div>
      <RecordsTable label="My invitations" columns={['Invitee','Reference','Status']} actions className="min-w-[385px]" empty={!guestInvitations.length ? 'No guest invitations have been issued.' : undefined}>
        {guestInvitations.map((invitation) => {
          const name = invitationName(state, invitation.id)
          return <tr key={invitation.id}><td className="font-medium">{name}</td><td><TableReference value={invitation.reference}/></td><td><StatusBadge status={invitation.status}/></td>
            <td className="row-actions-cell"><RowActions name={name} groups={invitationActions(invitation, name)}/></td></tr>
        })}
      </RecordsTable>
    </section>}
    {pathname === '/member/invitations/personal' && invitationTarget && <><div className="mb-4 rounded-md border border-accent/40 bg-accent/10 p-3 text-xs leading-5">Personal member invitation. It is separate from your guest invitation allocation.</div><InvitationCard state={state} invitation={invitationTarget}/></>}
    {pathname === '/member/profile' && <section className="max-w-xl rounded-lg border border-border bg-card p-5"><h2 className="text-sm font-semibold">Member profile</h2><dl className="mt-4 grid grid-cols-2 gap-4 text-sm">{[['Name', memberName(member)], ['Reference', member.reference], ['Phone', member.phone], ['Email', member.email ?? 'Not provided'], ['Membership status', member.status], ['Portal access', member.accountAccess]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-medium [overflow-wrap:anywhere]">{value}</dd></div>)}</dl><p className="mt-5 text-xs text-muted-foreground">Contact the planning committee to update member account details.</p></section>}
    </main>{dialog && <WorkspaceDialog title="Invite a guest" description={`${remaining} invitation ${remaining === 1 ? 'slot' : 'slots'} remaining. Each guest uses one slot.`} pending={pending} onClose={() => setDialog(false)}>{notice.error && <p role="alert" className="px-5 pt-3 text-xs text-destructive">{notice.message}</p>}<form onSubmit={submitGuest} className={dialogForm}><label className="flex flex-col gap-1 text-xs text-muted-foreground">Title (optional)<select {...form.register('title')} className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"><option value="">Select</option>{['Mr.', 'Mrs.', 'Miss', 'Dr.', 'Chief', 'Otunba', 'Prof.'].map((title) => <option key={title}>{title}</option>)}</select></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Full name<input {...form.register('fullName')} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/>{form.formState.errors.fullName && <span className="text-xs text-destructive">{form.formState.errors.fullName.message}</span>}</label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Phone number (optional)<input {...form.register('phone')} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Email address (optional)<input type="email" {...form.register('email')} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/>{form.formState.errors.email && <span className="text-xs text-destructive">{form.formState.errors.email.message}</span>}</label><footer className={dialogFooter}><button type="button" onClick={() => setDialog(false)} disabled={pending} className={dialogCancel}>Cancel</button><button disabled={pending || remaining <= 0} className={dialogSubmit}>{pending ? 'Creating…' : <>Create invitation <ArrowRight className="ml-1 inline" size={13}/></>}</button></footer></form></WorkspaceDialog>}</div>
}
