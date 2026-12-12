'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowLeft, Share2 } from 'lucide-react'
import { InvitationCard } from '@/components/shared/invitation-card'
import { WorkspaceDialog } from '@/components/shared/workspace-dialog'
import { AdminLayout } from '@/components/layout/admin-layout'
import { StatusBadge, TableReference } from '@/components/shared/records-table'
import { useEvent } from '@/providers/event-provider'
import { RowActions } from '@/components/shared/row-actions'
import { memberAdminAction } from '@/features/members/member-admin-action'
import { deleteMemberAction } from './delete-member-action'
import { guestName, invitationName, memberName } from '@/lib/event'

export function MemberDetails() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const { state, currentUser, pending, update } = useEvent()
  const [previewId, setPreviewId] = useState<string>()
  const member = state.members.find((item) => item.id === params.id)
  if (!member) return <AdminLayout title="Member details"><div className="rounded-lg border border-border bg-card p-8 text-center"><h1 className="text-lg font-semibold text-destructive">Member not found</h1><Link href="/dashboard/members" className="mt-3 inline-block text-sm text-primary">Back to members</Link></div></AdminLayout>
  const guests = state.guests.filter((guest) => guest.memberId === member.id)
  const invitations = state.invitations.filter((invitation) => invitation.memberId === member.id)
  const preview = invitations.find((item) => item.id === previewId)
  const adjustments = state.adjustments.filter((item) => item.memberId === member.id).reverse()
  const checkedIn = state.checkIns.filter((item) => !item.reversedAt && invitations.some((invitation) => invitation.id === item.invitationId))
  return <AdminLayout title="Member details"><div className="flex flex-col gap-4"><Link href="/dashboard/members" className="inline-flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={14}/>Association Members</Link><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-xs text-muted-foreground">{member.reference}</p><h1 className="mt-1 text-2xl font-semibold">{memberName(member)}</h1><p className="mt-1 text-sm text-muted-foreground">Registered {new Date(member.registeredAt).toLocaleDateString()} by {member.registeredBy}</p></div><div className="flex flex-wrap gap-2"><StatusBadge status={member.status}/><span className="text-xs text-muted-foreground">Access <StatusBadge status={member.accountAccess}/></span>{currentUser.role === 'administrator' && <RowActions name={memberName(member)} groups={[{ items: [
    memberAdminAction(state, member, currentUser, pending, update),
    state.users.find(user => user.memberId === member.id)?.role !== 'administrator' && deleteMemberAction(state, member, pending, async () => {
      await update('deleteMember', { id: member.id })
      toast.success(`${memberName(member)} was deleted.`)
      router.replace('/dashboard/members')
    }),
  ] }]}/>}</div></div><div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[['Allocated', member.allocation], ['Used', member.consumedSlots], ['Remaining', member.allocation - member.consumedSlots], ['Attendance', checkedIn.length]].map(([label, value]) => <article key={String(label)} className="rounded-lg border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></article>)}</div><div className="grid gap-4 lg:grid-cols-2"><section className="rounded-lg border border-border bg-card"><div className="border-b border-border p-4"><h2 className="text-sm font-semibold">Member information</h2></div><dl className="grid grid-cols-2 gap-4 p-4 text-sm">{[['Phone', member.phone], ['Email', member.email ?? 'Not provided'], ['Registration date', new Date(member.registeredAt).toLocaleDateString()], ['Registered by', member.registeredBy], ['Portal onboarding', member.onboardingStatus ?? 'Unavailable']].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 [overflow-wrap:anywhere]">{value}</dd></div>)}</dl></section><section className="rounded-lg border border-border bg-card"><div className="border-b border-border p-4"><h2 className="text-sm font-semibold">Allocation history</h2></div>{adjustments.length ? adjustments.map((item) => <div key={item.id} className="border-b border-border/70 px-4 py-3 last:border-0"><div className="flex justify-between text-xs"><span className="font-medium">{item.previousAllocation} → {item.newAllocation} ({item.amount > 0 ? '+' : ''}{item.amount})</span><time className="text-muted-foreground">{new Date(item.createdAt).toLocaleDateString()}</time></div><p className="mt-1 text-xs text-muted-foreground">{item.reason} · {item.administrator}</p></div>) : <p className="p-4 text-xs text-muted-foreground">No allocation changes recorded.</p>}</section></div><section className="overflow-hidden rounded-lg border border-border bg-card"><div className="border-b border-border p-4"><h2 className="text-sm font-semibold">Invited guests</h2><p className="text-xs text-muted-foreground">{guests.length} guest records linked to this member</p></div>{guests.length ? guests.map((guest) => { const invitation = invitations.find((item) => item.guestId === guest.id); return <div key={guest.id} className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3 last:border-0"><div><p className="text-sm font-medium [overflow-wrap:anywhere]">{guestName(guest)}</p><TableReference value={invitation?.reference}/></div><span className="text-xs capitalize text-muted-foreground">{invitation ? invitation.status : '—'}</span></div>}) : <p className="p-5 text-sm text-muted-foreground">No guests registered yet.</p>}</section><section className="rounded-lg border border-border bg-card p-4"><h2 className="text-sm font-semibold">Invitation history</h2>{invitations.map((invitation) => <div key={invitation.id} className="mt-3 flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-xs"><span>{invitation.type === 'member' ? 'Personal member invitation' : invitationName(state, invitation.id)}</span><div className="flex min-w-0 flex-wrap items-center gap-2"><TableReference value={invitation.reference}/><StatusBadge status={invitation.status}/><RowActions name={invitation.reference} groups={[{ items: [
    { label: 'View and share invitation', icon: Share2, opensDialog: true, run: () => setPreviewId(invitation.id) },
  ] }]}/></div></div>)}</section></div>
    {preview && <WorkspaceDialog preview title="Invitation preview" width="max-w-2xl" onClose={() => setPreviewId(undefined)}>
      <InvitationCard key={preview.id} state={state} invitation={preview} onClose={() => setPreviewId(undefined)}/>
    </WorkspaceDialog>}
  </AdminLayout>
}
