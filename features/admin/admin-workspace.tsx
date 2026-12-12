'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { TitleSelect } from '@/components/shared/title-select'
import { titleSchema } from '@/lib/titles.mjs'
import { Controller, useForm } from 'react-hook-form'
import { ArrowDownToLine, ArrowUpRight, Check, CirclePlus, Eye, KeyRound, Pencil, Search, Share2, ShieldCheck, SlidersHorizontal, Ticket, TicketX, Undo2, UserCheck, UserMinus, UserPlus, Users, UsersRound } from 'lucide-react'
import { useEvent } from '@/providers/event-provider'
import { activeCheckIns, guestName, invitationName, memberName } from '@/lib/event'
import { downloadCsv } from '@/lib/download'
import type { MemberAccessDetails, User } from '@/types/domain'
import { InvitationCard } from '@/components/shared/invitation-card'
import { MemberAccessCard } from '@/components/shared/member-access-card'
import { AdminLayout } from '@/components/layout/admin-layout'
import { memberAdminAction } from '@/features/members/member-admin-action'
import { deleteMemberAction } from '@/features/members/delete-member-action'
import { StaffAccounts } from '@/features/admin/staff-accounts'

import { Button } from '@/components/ui/button'
import { RowActions } from '@/components/shared/row-actions'
import { RecordsTable, StatusBadge, TableReference } from '@/components/shared/records-table'
import { WorkspaceDialog, dialogCancel, dialogDanger, dialogFooter, dialogForm, dialogSubmit } from '@/components/shared/workspace-dialog'

const memberSchema = z.object({ title: titleSchema, firstName: z.string().trim().min(2).max(60), lastName: z.string().trim().min(2).max(60), phone: z.string().trim().min(7).max(24), email: z.union([z.literal(''), z.string().email()]), reference: z.string().max(24), allocation: z.coerce.number().int().min(0) })
const guestSchema = z.object({ title: titleSchema, fullName: z.string().trim().min(1).max(120), phone: z.string().max(24), email: z.union([z.literal(''), z.string().email()]) })

export function AdminWorkspace({ section }: { section: string }) {
  const { state, currentUser, update, issueMemberAccess, pending } = useEvent()
  const [query, setQuery] = useState('')
  const [memberFilter, setMemberFilter] = useState('all')
  const [memberPage, setMemberPage] = useState(0)
  const [showAdd, setShowAdd] = useState(false)
  const [access, setAccess] = useState<MemberAccessDetails | null>(null)
  const [resetTarget, setResetTarget] = useState<{ id: string; name: string; existing: boolean } | null>(null)
  const [accessError, setAccessError] = useState('')
  const disclosureEpoch = useRef(0)
  useEffect(() => {
    function discardDisclosure() {
      disclosureEpoch.current++
      flushSync(() => setAccess(null))
    }
    window.addEventListener('pagehide', discardDisclosure)
    return () => { window.removeEventListener('pagehide', discardDisclosure) }
  }, [])
  const [editingMember, setEditingMember] = useState<string | null>(null)
  const [guesting, setGuesting] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ id: string; created?: boolean }>()
  const previewInvitation = state.invitations.find((item) => item.id === preview?.id)
  const [adjusting, setAdjusting] = useState<string | null>(null)
  const [notice, setNotice] = useState({ message: '', error: false })
  const [eventDraft, setEventDraft] = useState(state.event)
  const guestForm = useForm<z.input<typeof guestSchema>, unknown, z.output<typeof guestSchema>>({ resolver: zodResolver(guestSchema), defaultValues: { title: '', fullName: '', phone: '', email: '' } })
  const memberForm = useForm<z.input<typeof memberSchema>, unknown, z.output<typeof memberSchema>>({ resolver: zodResolver(memberSchema), defaultValues: { title: '', firstName: '', lastName: '', phone: '', email: '', reference: '', allocation: state.event.defaultAllocation } })
  const admin = currentUser.role === 'administrator'
  const showNotice = (message: string, error = false) => setNotice({ message, error })
  const addMember = (event: React.FormEvent<HTMLFormElement>) => memberForm.handleSubmit(async (values) => {
    if (!editingMember && !values.email) { memberForm.setError("email", { message: "Enter the email used for portal access." }); return }
    try {
      if (editingMember) { await update('editMember', { ...values, id: editingMember }); showNotice('Member details updated.') }
      else {
        const epoch = disclosureEpoch.current
        const details = await issueMemberAccess('createMember', { ...values, event: state.event.id })
        if (epoch === disclosureEpoch.current) setAccess(details)
      }
      setShowAdd(false); setEditingMember(null); memberForm.reset({ title: '', firstName: '', lastName: '', phone: '', email: '', reference: '', allocation: state.event.defaultAllocation })
    } catch (error) { showNotice(error instanceof Error ? error.message : 'Unable to save member.', true) }
  })(event)
  const addGuestForMember = guestForm.handleSubmit(async (values) => {
    if (!guesting) return
    try { const id = await update('issueGuest', { ...values, id: guesting }); if (id) setPreview({ id, created: true }); setGuesting(null); guestForm.reset(); showNotice('Guest invitation created and allocation updated.') }
    catch (error) { showNotice(error instanceof Error ? error.message : 'Unable to register guest.', true) }
  })
  const counts = { members: state.members.length, allocated: state.members.reduce((sum, item) => sum + item.allocation, 0), issued: state.invitations.filter((item) => item.type === 'guest' && item.status !== 'revoked').length, remaining: state.members.reduce((sum, item) => sum + item.allocation - item.consumedSlots, 0), guests: state.guests.length }
  const checked = activeCheckIns(state)
  const checkedGuestIds = new Set(checked.map((item) => state.invitations.find((inv) => inv.id === item.invitationId)).filter((inv) => inv?.type === 'guest').map((inv) => inv?.guestId))
  const checkedMemberIds = new Set(checked.map((item) => state.invitations.find((inv) => inv.id === item.invitationId)).filter((inv) => inv?.type === 'member').map((inv) => inv?.memberId))
  const exhausted = state.members.filter((member) => member.consumedSlots >= member.allocation).length
  const isMembers = section === 'members'
  const isGuests = section === 'guests'
  const isInvitations = section === 'invitations'
  const isAttendance = section === 'attendance'
  const pageTitle = ({ dashboard: 'Dashboard', members: 'Association Members', guests: 'Guests', invitations: 'Invitations', attendance: 'Attendance', users: 'Users', 'audit-logs': 'Audit Logs', settings: 'Settings' } as Record<string, string>)[section] ?? 'Dashboard'
  const filteredMembers = state.members.filter((member) => `${memberName(member)} ${member.phone} ${member.reference}`.toLowerCase().includes(query.toLowerCase()) && (memberFilter === 'all' || member.status === memberFilter))
  const currentMemberPage = Math.min(memberPage, Math.max(0, Math.ceil(filteredMembers.length / 10) - 1))
  const pagedMembers = filteredMembers.slice(currentMemberPage * 10, currentMemberPage * 10 + 10)
  const filteredGuests = state.guests.filter((guest) => `${guestName(guest)} ${guest.phone ?? ''} ${guest.id}`.toLowerCase().includes(query.toLowerCase()))
  const filteredInvitations = state.invitations.filter((invitation) => `${invitation.reference} ${invitationName(state, invitation.id)}`.toLowerCase().includes(query.toLowerCase()))
  const archivedAttendance = state.archivedCheckIns?.filter((record) =>
    `${record.name} ${record.reference} ${record.memberReference}`.toLowerCase().includes(query.toLowerCase()),
  ) ?? []
  const exportRows = isMembers
    ? [['Name','Reference','Phone','Allocated','Used','Status'], ...filteredMembers.map((m) => [memberName(m),m.reference,m.phone,m.allocation,m.consumedSlots,m.status])]
    : isGuests
      ? [['Name','Phone','Invited'], ...filteredGuests.map((g) => [guestName(g),g.phone ?? '',g.invitedAt])]
      : [['Name','Reference','Status','Checked in'], ...filteredInvitations.map((i) => [invitationName(state,i.id),i.reference,i.status,checked.find((c) => c.invitationId===i.id)?.checkedInAt ?? '']),
        ...archivedAttendance.map((record) => [record.name, record.reference, record.reversedAt ? 'Archived (reversed)' : 'Archived (checked in)', record.checkedInAt])]
  async function issueReplacementAccess() {
    if (!resetTarget || pending) return
    try {
      setAccessError('')
      const epoch = disclosureEpoch.current
      const details = await issueMemberAccess(resetTarget.existing ? 'resetMemberCredentials' : 'provisionMemberAccess', { id: resetTarget.id })
      if (epoch === disclosureEpoch.current) setAccess(details)
      setResetTarget(null)
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : 'Unable to issue member access.')
    }
  }

  function ownerName(id: string) {
    const owner = state.members.find((member) => member.id === id)
    return owner ? memberName(owner) : '—'
  }

  async function shareAccessCard(id: string) {
    const epoch = disclosureEpoch.current
    try {
      setNotice({ message: '', error: false })
      const details = await issueMemberAccess('shareMemberAccessCard', { id })
      if (epoch === disclosureEpoch.current) setAccess(details)
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Unable to open the access card.', true)
    }
  }

  async function activateMember(id: string) {
    try {
      await update('setAccess', { id, member: true, active: true })
      showNotice('Member access activated.')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Unable to update access.', true)
    }
  }

  const metricList = [
    ['Registered members', counts.members, UsersRound], ['Allocated invitations', counts.allocated, Ticket], ['Invitations issued', counts.issued, ArrowUpRight], ['Remaining slots', counts.remaining, CirclePlus], ['Registered guests', counts.guests, Users], ['Members checked in', checkedMemberIds.size, Check], ['Guests checked in', checkedGuestIds.size, ShieldCheck], ['Total attendance', checked.length, Users], ['Members at allocation limit', exhausted, CirclePlus],
  ] as const

  return <AdminLayout title={pageTitle}>
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs text-muted-foreground">Egbe Ajiroba Adimula Ile Ijesa · Iwude 2026</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">{section === 'dashboard' ? `Welcome, ${currentUser.name.split(' ')[0]}` : pageTitle}</h1><p className="mt-1 text-sm text-muted-foreground">{section === 'dashboard' ? 'A live view of invitation allocation and event attendance.' : isMembers ? 'Manage association members and their guest invitation allocations.' : isGuests ? 'Guests registered by association members.' : isInvitations ? 'Track guest and personal member invitations.' : isAttendance ? 'Admission records from the event entrance.' : 'Manage event administration.'}</p></div>{isMembers && <button onClick={() => { setNotice({ message: '', error: false }); setEditingMember(null); memberForm.reset({ title: '', firstName: '', lastName: '', phone: '', email: '', reference: '', allocation: state.event.defaultAllocation }); setShowAdd(true) }} className="inline-flex items-center gap-2 rounded-md bg-primary px-3.5 py-2.5 text-xs font-semibold text-primary-foreground"><CirclePlus size={15}/>Add member</button>}</div>
      {notice.message && <p role={notice.error ? "alert" : "status"} className={`rounded-md border border-border bg-card px-3 py-2 text-sm ${notice.error ? "text-destructive" : "text-success"}`}>{notice.message}</p>}
      {section === 'dashboard' && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{metricList.map(([label, value, Icon]) => <article key={label} className="rounded-lg border border-border bg-card p-4"><div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">{label}</p><Icon size={16} className="text-primary"/></div><p className="mt-3 text-2xl font-semibold">{value.toLocaleString()}</p></article>)}</div>
        <div className="grid gap-4 xl:grid-cols-2"><section className="overflow-hidden rounded-lg border border-border bg-card"><div className="flex items-center justify-between border-b border-border px-4 py-3"><div><h2 className="text-sm font-semibold">Recent guest registrations</h2><p className="text-xs text-muted-foreground">Latest member invitations</p></div><Link className="text-xs font-medium text-primary" href="/dashboard/guests">All guests</Link></div>{state.guests.slice(-5).reverse().map((guest) => <div key={guest.id} className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3 last:border-0"><div><p className="text-sm font-medium [overflow-wrap:anywhere]">{guestName(guest)}</p><p className="text-xs text-muted-foreground">Invited by {memberName(state.members.find((item) => item.id === guest.memberId) ?? state.members[0])}</p></div><time className="text-xs text-muted-foreground">{new Date(guest.invitedAt).toLocaleDateString()}</time></div>)}</section>
        <section className="overflow-hidden rounded-lg border border-border bg-card"><div className="border-b border-border px-4 py-3"><h2 className="text-sm font-semibold">Member allocation usage</h2><p className="text-xs text-muted-foreground">Issued invitations against each allocation</p></div><div className="flex flex-col divide-y divide-border/70">{state.members.slice(0, 6).map((member) => <div key={member.id} className="px-4 py-3"><div className="flex items-center justify-between gap-3"><Link href={`/dashboard/members/${member.id}`} className="text-sm font-medium hover:text-primary">{memberName(member)}</Link><span className="text-xs tabular-nums text-muted-foreground">{member.consumedSlots} / {member.allocation}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${member.allocation ? Math.min(100, member.consumedSlots / member.allocation * 100) : 100}%` }}/></div></div>)}</div></section></div>
        <section className="min-w-0 rounded-lg border border-border bg-card p-4"><h2 className="text-sm font-semibold">Recent check-ins</h2>{checked.length ? <div className="mt-3 divide-y divide-border">{checked.slice(-5).reverse().map((item) => <div key={item.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 break-all py-2 text-xs"><span>{invitationName(state, item.invitationId)} · {state.invitations.find((inv) => inv.id === item.invitationId)?.reference}</span><span className="text-muted-foreground">{new Date(item.checkedInAt).toLocaleString()}</span></div>)}</div> : <p className="mt-2 text-xs text-muted-foreground">No arrivals recorded yet.</p>}</section>
      </>}
      {(isMembers || isGuests || isInvitations || isAttendance) && <>
        <div className="flex flex-wrap items-center gap-2"><label className="relative min-w-0 flex-1 basis-48"><Search size={15} className="absolute left-3 top-2.5 text-muted-foreground"/><input value={query} onChange={(event) => { setQuery(event.target.value); setMemberPage(0) }} placeholder="Search records" className="h-9 w-full rounded-md border border-input bg-card pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring/30"/></label>{isMembers && <select value={memberFilter} onChange={(event) => { setMemberFilter(event.target.value); setMemberPage(0) }} className="h-9 rounded-md border border-input bg-card px-2 text-xs"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>}<button onClick={() => downloadCsv(`iwude-${section}.csv`, exportRows)} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs"><ArrowDownToLine size={14}/>Export</button></div>
        {isMembers && <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          <RecordsTable label="Association members" columns={['Member','Phone','Reference','Allocated','Used','Remaining','Guests In','Status']} numeric={['Allocated','Used','Remaining','Guests In']} actions className="min-w-[740px]" empty={!filteredMembers.length ? 'No members match this search.' : undefined}>
            {pagedMembers.map((member) => {
              const name = memberName(member)
              const href = `/dashboard/members/${member.id}`
              const personal = state.invitations.find((item) => item.memberId === member.id && item.type === 'member')
              const active = member.status === 'active'
              const hasAccount = state.users.some((user) => user.memberId === member.id)
              return <tr key={member.id}>
                <td><Link href={href} className="font-semibold hover:underline">{name}</Link><div title={member.email} className="mt-0.5 max-w-48 break-all text-[10px] text-muted-foreground">{member.email ?? 'No email'}</div></td>
                <td className="whitespace-nowrap">{member.phone}</td><td><TableReference value={member.reference}/></td>
                <td className="numeric-cell">{member.allocation}<div className="ml-auto mt-1 h-1 w-12 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-success" style={{ width: `${member.allocation ? member.consumedSlots / member.allocation * 100 : 0}%` }}/></div></td>
                <td className="numeric-cell">{member.consumedSlots}</td><td className="numeric-cell">{member.remainingSlots}</td>
                <td className="numeric-cell">{state.guests.filter((guest) => guest.memberId === member.id && checkedGuestIds.has(guest.id)).length}</td>
                <td><StatusBadge status={member.status}/></td>
                <td className="row-actions-cell"><RowActions name={name} groups={[
                  { label: 'Member management', items: [
                    { label: 'View member', icon: Eye, href },
                    admin && { label: 'Edit member', icon: Pencil, opensDialog: true, disabled: pending, run: () => {
                      setNotice({ message: '', error: false })
                      setEditingMember(member.id)
                      memberForm.reset({ title: member.title, firstName: member.firstName, lastName: member.lastName, phone: member.phone, email: member.email ?? '', reference: member.reference, allocation: member.allocation })
                      setShowAdd(true)
                    } },
                    admin && { label: 'Adjust allocation', icon: SlidersHorizontal, opensDialog: true, disabled: pending, run: () => { setNotice({ message: '', error: false }); setAdjusting(member.id) } },
                  ] },
                  { label: 'Invitations', items: [
                    admin && { label: 'Invite guest', icon: UserPlus, opensDialog: true, disabled: pending || !active || member.remainingSlots <= 0, run: () => { setNotice({ message: '', error: false }); guestForm.reset(); setGuesting(member.id) } },
                    personal && { label: 'View personal invitation', icon: Ticket, opensDialog: true, run: () => setPreview({ id: personal.id }) },
                    (admin || member.registeredById === currentUser.id) && {
                      label: 'Share access card', icon: Share2, opensDialog: true, disabled: pending || !active,
                      run: () => void shareAccessCard(member.id),
                    },
                  ] },
                  { label: 'Account management', items: [
                    memberAdminAction(state, member, currentUser, pending, update),
                    admin && { label: hasAccount ? 'Reset member access' : 'Set up member access', icon: KeyRound,
                      destructive: hasAccount, opensDialog: true, disabled: pending || !active, run: () => {
                        setAccessError('')
                        setResetTarget({ id: member.id, name, existing: hasAccount })
                      } },
                    admin && currentUser.memberId !== member.id && (active
                      ? { label: 'Deactivate member', icon: UserMinus, disabled: pending, confirm: { description: `${name} will lose access to the member portal until reactivated.`, run: async () => {
                        await update('setAccess', { id: member.id, member: true, active: false })
                        showNotice('Member access deactivated.')
                      } } }
                      : { label: 'Activate member', icon: UserCheck, disabled: pending, run: () => void activateMember(member.id) }),
                  ] },
                  { items: [admin && state.users.find(user => user.memberId === member.id)?.role !== 'administrator' && deleteMemberAction(state, member, pending, async () => {
                    await update('deleteMember', { id: member.id })
                    showNotice(`${name} was deleted.`)
                  })] },
                ]}/></td>
              </tr>
            })}
          </RecordsTable>
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
            <span>{filteredMembers.length ? currentMemberPage * 10 + 1 : 0}–{Math.min((currentMemberPage + 1) * 10, filteredMembers.length)} of {filteredMembers.length}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={currentMemberPage === 0} onClick={() => setMemberPage(currentMemberPage - 1)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={(currentMemberPage + 1) * 10 >= filteredMembers.length} onClick={() => setMemberPage(currentMemberPage + 1)}>Next</Button>
            </div>
          </footer>
        </section>}
        {isGuests && <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          <RecordsTable label="Guests" columns={['Guest','Inviting member','Phone','Reference','Invited','Status']} className="min-w-[560px]" empty={!filteredGuests.length ? 'No guests match this search.' : undefined}>
            {filteredGuests.map((guest) => {
              const invitation = state.invitations.find((item) => item.guestId === guest.id)
              return <tr key={guest.id}><td className="font-medium">{guestName(guest)}</td><td>{ownerName(guest.memberId)}</td><td className="whitespace-nowrap">{guest.phone ?? '—'}</td><td><TableReference value={invitation?.reference}/></td><td className="whitespace-nowrap">{new Date(guest.invitedAt).toLocaleDateString()}</td><td><StatusBadge status={invitation?.status}/></td></tr>
            })}
          </RecordsTable>
        </section>}
        {isInvitations && <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          <RecordsTable label="Invitations" columns={['Reference','Invitee','Type','Inviting member','Issued','Status']} actions className="min-w-[610px]" empty={!filteredInvitations.length ? 'No invitations match this search.' : undefined}>
            {filteredInvitations.map((invitation) => {
              const name = invitationName(state, invitation.id)
              return <tr key={invitation.id}><td><TableReference value={invitation.reference}/></td><td className="font-medium">{name}</td><td className="capitalize">{invitation.type}</td><td>{ownerName(invitation.memberId)}</td><td className="whitespace-nowrap">{new Date(invitation.issuedAt).toLocaleDateString()}</td><td><StatusBadge status={invitation.status}/></td>
                <td className="row-actions-cell"><RowActions name={name} groups={[{ items: [{ label: 'View and share invitation', icon: Share2, opensDialog: true, run: () => setPreview({ id: invitation.id }) }, admin && invitation.status === 'active' && {
                  label: 'Cancel invitation', icon: TicketX, disabled: pending, confirm: {
                    description: `Cancel the invitation for ${name}?${invitation.type === 'guest' ? ' Its guest slot will be restored.' : ''}`,
                    run: async () => { await update('cancelInvitation', { id: invitation.id }); showNotice('Invitation cancelled.') },
                  },
                }] }]}/></td></tr>
            })}
          </RecordsTable>
        </section>}
        {isAttendance && <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          <div className="grid grid-cols-2 gap-3 border-b border-border p-4 md:grid-cols-4">{[['Expected members', state.members.filter((item) => item.status === 'active').length], ['Expected guests', state.guests.length], ['Members checked in', checkedMemberIds.size], ['Guests checked in', checkedGuestIds.size]].map(([label, value]) => <div key={String(label)}><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p></div>)}</div>
          <RecordsTable label="Attendance" columns={['Name','Reference','Kind','Invited by','Check-in time','Verified by','Status']} actions className="min-w-[690px]" empty={!filteredInvitations.length ? 'No current attendance records match this search.' : undefined}>
            {filteredInvitations.map((invitation) => {
              const checkIn = checked.find((item) => item.invitationId === invitation.id)
              const name = invitationName(state, invitation.id)
              return <tr key={invitation.id}><td>{name}</td><td><TableReference value={invitation.reference}/></td><td className="capitalize">{invitation.type}</td><td>{ownerName(invitation.memberId)}</td><td>{checkIn ? new Date(checkIn.checkedInAt).toLocaleString() : '—'}</td><td>{checkIn?.verifiedBy ?? '—'}</td><td><StatusBadge status={checkIn ? 'checked in' : invitation.status === 'active' ? 'expected' : invitation.status}/></td>
                <td className="row-actions-cell"><RowActions name={name} groups={[{ items: [admin && checkIn && {
                  label: 'Reverse check-in', icon: Undo2, disabled: pending, confirm: {
                    description: `Reverse the check-in for ${name}? The invitation can be admitted again.`,
                    run: async () => { await update('reverseCheckIn', { id: checkIn.id }); showNotice('Check-in reversed and audit history updated.') },
                  },
                }] }]}/></td></tr>
            })}
          </RecordsTable>
        </section>}
        {isAttendance && archivedAttendance.length > 0 && <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          <header className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">Attendance history for deleted members</h2>
          </header>
          <RecordsTable label="Archived attendance" columns={['Name','Invitation','Type','Member reference','Check-in time','Verified by','Status']} className="min-w-[690px]">
            {archivedAttendance.map((record) => <tr key={record.id}>
              <td>{record.name}</td><td><TableReference value={record.reference}/></td><td className="capitalize">{record.type}</td>
              <td><TableReference value={record.memberReference}/></td><td>{new Date(record.checkedInAt).toLocaleString()}</td>
              <td>{record.verifier}</td><td><StatusBadge status={record.reversedAt ? 'reversed' : 'checked in'}/></td>
            </tr>)}
          </RecordsTable>
        </section>}
      </>}
      {section === 'users' && <StaffAccounts/>}
      {section === 'audit-logs' && <section className="rounded-lg border border-border bg-card">{state.auditLogs.length ? [...state.auditLogs].reverse().map((log) => <article key={log.id} className="border-b border-border px-4 py-3 last:border-0"><div className="flex justify-between gap-3"><p className="text-sm font-medium">{log.action}</p><time className="text-xs text-muted-foreground">{new Date(log.createdAt).toLocaleString()}</time></div><p className="mt-1 text-xs text-muted-foreground">{log.actorName} · {log.details}</p></article>) : <p className="p-8 text-center text-sm text-muted-foreground">Changes to allocations, invitations and attendance will appear here.</p>}</section>}
      {section === 'settings' && <form onSubmit={async (event) => { event.preventDefault(); try { await update('updateEvent', eventDraft); showNotice('Event settings saved.') } catch (error) { showNotice(error instanceof Error ? error.message : 'Unable to save settings.', true) } }} className="max-w-2xl rounded-lg border border-border bg-card p-5"><h2 className="text-sm font-semibold">Current event</h2><p className="mt-1 text-xs text-muted-foreground">Configure event facts and the default initial guest allocation.</p><div className="mt-5 grid gap-3 sm:grid-cols-2">{([['Association', 'association'], ['Event name', 'name'], ['Date', 'date'], ['Time', 'time'], ['Venue', 'venue']] as const).map(([label, key]) => <label key={key} className="flex flex-col gap-1 text-xs text-muted-foreground">{label}<input value={eventDraft[key]} onChange={(event) => setEventDraft((current) => ({ ...current, [key]: event.target.value }))} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label>)}<label className="flex flex-col gap-1 text-xs text-muted-foreground">Default guest allocation<input type="number" min="0" max={eventDraft.allocationLimit} value={eventDraft.defaultAllocation} onChange={(event) => setEventDraft((current) => ({ ...current, defaultAllocation: Number(event.target.value) }))} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Maximum allocation<input type="number" min={eventDraft.defaultAllocation} required value={eventDraft.allocationLimit} onChange={(event) => setEventDraft((current) => ({ ...current, allocationLimit: Number(event.target.value) }))} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label></div><div className="mt-4 flex items-center justify-end border-t border-border pt-4"><button disabled={pending} className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Save settings</button></div></form>}
    </div>
    {previewInvitation && <WorkspaceDialog preview title={preview?.created ? 'Guest invitation created' : 'Invitation preview'} width="max-w-2xl" onClose={() => setPreview(undefined)}>
      <InvitationCard key={previewInvitation.id} state={state} invitation={previewInvitation} onClose={() => setPreview(undefined)}/>
    </WorkspaceDialog>}
    {(resetTarget || access) && <WorkspaceDialog
      title={access ? 'Member access card' : resetTarget?.existing ? 'Reset member access' : 'Set up member access'}
      description={access ? 'Share only with the intended member.' : resetTarget?.existing
        ? `Issue a new temporary password for ${resetTarget.name}? Their current password and existing portal sessions will stop working.`
        : `Create portal access for ${resetTarget?.name}.`}
      preview={Boolean(access)}
      width={access ? 'max-w-xl' : 'max-w-md'}
      pending={pending}
      onClose={() => { setAccess(null); setResetTarget(null); setAccessError('') }}
    >
      {access ? <MemberAccessCard access={access} onDone={() => setAccess(null)}/> : <div className={dialogForm}>
        {accessError && <p role="alert" className="text-xs text-destructive">{accessError}</p>}
        <div className={dialogFooter}>
          <button type="button" disabled={pending} onClick={() => setResetTarget(null)} className={dialogCancel}>Cancel</button>
          <button type="button" disabled={pending} onClick={issueReplacementAccess} className={resetTarget?.existing ? dialogDanger : dialogSubmit}>
            {pending ? 'Issuing…' : resetTarget?.existing ? 'Reset member access' : 'Create member access'}
          </button>
        </div>
      </div>}
    </WorkspaceDialog>}
    {showAdd && <WorkspaceDialog title={editingMember ? 'Edit association member' : 'Register association member'} description={editingMember ? 'Contact and membership details.' : 'Creates member access and a personal invitation.'} pending={pending} width="max-w-lg" onClose={() => setShowAdd(false)}>{notice.error && <p role="alert" className="px-5 pt-3 text-xs text-destructive">{notice.message}</p>}<form onSubmit={addMember} className="grid gap-3 p-5 sm:grid-cols-2"><Controller name="title" control={memberForm.control} render={({ field, fieldState }) => <TitleSelect value={field.value} onChange={field.onChange} error={fieldState.error?.message}/>}/><label className="flex flex-col gap-1 text-xs text-muted-foreground">First name<input className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" {...memberForm.register('firstName')}/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Last name<input className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" {...memberForm.register('lastName')}/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Phone number<input className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" {...memberForm.register('phone')}/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Email (optional)<input className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" {...memberForm.register('email')}/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Membership reference (optional)<input className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" {...memberForm.register('reference')}/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Initial guest allocation<input type="number" min="0" max={state.event.allocationLimit} disabled className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60" {...memberForm.register('allocation')}/><span className="text-[10px]">Default: {state.event.defaultAllocation}</span></label>{Object.values(memberForm.formState.errors).map((error, index) => <p key={index} role="alert" className="col-span-full text-xs text-destructive">{error.message}</p>)}<div className={`col-span-full ${dialogFooter}`}><button type="button" disabled={pending} onClick={() => setShowAdd(false)} className={dialogCancel}>Cancel</button><button disabled={pending} className={dialogSubmit}>{pending ? 'Saving…' : editingMember ? 'Save changes' : 'Register member'}</button></div></form></WorkspaceDialog>}
    {guesting && <WorkspaceDialog title="Register guest for member" description={`${ownerName(guesting)} · ${state.members.find((item) => item.id === guesting)?.remainingSlots ?? 0} slots remaining`} pending={pending} onClose={() => setGuesting(null)}>{notice.error && <p role="alert" className="px-5 pt-3 text-xs text-destructive">{notice.message}</p>}<form onSubmit={addGuestForMember} className={dialogForm}><Controller name="title" control={guestForm.control} render={({ field, fieldState }) => <TitleSelect value={field.value} onChange={field.onChange} error={fieldState.error?.message}/>}/><label className="flex flex-col gap-1 text-xs text-muted-foreground">Full name<input {...guestForm.register('fullName')} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Phone (optional)<input {...guestForm.register('phone')} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Email (optional)<input {...guestForm.register('email')} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label>{Object.values(guestForm.formState.errors).map((error, index) => <p key={index} role="alert" className="col-span-full text-xs text-destructive">{error.message}</p>)}<footer className={`col-span-full ${dialogFooter}`}><button type="button" disabled={pending} onClick={() => setGuesting(null)} className={dialogCancel}>Cancel</button><button disabled={pending} className={dialogSubmit}>{pending ? 'Issuing…' : 'Issue invitation'}</button></footer></form></WorkspaceDialog>}
    {adjusting && admin && <AllocationDialog memberId={adjusting} actor={currentUser} onClose={() => setAdjusting(null)} error={notice.error ? notice.message : undefined} onSave={async (amount, reason) => { try { await update('adjustAllocation', { id: adjusting, amount, reason }); setAdjusting(null); showNotice('Allocation and audit history updated.') } catch (error) { showNotice(error instanceof Error ? error.message : 'Unable to adjust allocation.', true) } }}/ >}
  </AdminLayout>
}

function AllocationDialog({ memberId, actor, onClose, onSave, error }: { memberId: string; actor: User; onClose: () => void; onSave: (amount: number, reason: string) => Promise<void>; error?: string }) {
  const { state, pending } = useEvent()
  const member = state.members.find((item) => item.id === memberId)
  const [direction, setDirection] = useState<'increase' | 'reduce'>('increase')
  const [amount, setAmount] = useState(1)
  const [reason, setReason] = useState('')
  if (!member || actor.role !== 'administrator') return null
  const delta = direction === 'increase' ? amount : -amount
  return <WorkspaceDialog title="Adjust invitation allocation" description={`${memberName(member)} · ${member.reference}`} pending={pending} onClose={onClose}>{error && <p role="alert" className="px-5 pt-3 text-xs text-destructive">{error}</p>}<div className="grid grid-cols-3 gap-2 p-5 text-center"><div className="rounded-md bg-muted p-3"><p className="text-[10px] text-muted-foreground">Allocated</p><p className="mt-1 text-lg font-semibold">{member.allocation}</p></div><div className="rounded-md bg-muted p-3"><p className="text-[10px] text-muted-foreground">Used</p><p className="mt-1 text-lg font-semibold">{member.consumedSlots}</p></div><div className="rounded-md bg-secondary p-3"><p className="text-[10px] text-muted-foreground">Remaining</p><p className="mt-1 text-lg font-semibold text-success">{member.allocation - member.consumedSlots}</p></div></div><form className="flex flex-col gap-3 px-5 pb-5" onSubmit={(event) => { event.preventDefault(); if (!pending && reason.trim() && Number.isInteger(amount) && amount >= 1) void onSave(delta, reason) }}><label className="flex flex-col gap-1 text-xs text-muted-foreground">Adjustment type<select value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"><option value="increase">Increase</option><option value="reduce">Reduce</option></select></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Number of slots<input type="number" min="1" max={state.event.allocationLimit} value={amount} onChange={(event) => setAmount(Number(event.target.value))} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">Reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} className="rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"/></label><div className="rounded-md bg-secondary p-3 text-xs text-secondary-foreground">New allocation: <strong>{member.allocation + delta}</strong> · Remaining: <strong>{member.allocation + delta - member.consumedSlots}</strong></div><footer className={`col-span-full ${dialogFooter}`}><button type="button" onClick={onClose} disabled={pending} className={dialogCancel}>Cancel</button><button disabled={pending || !reason.trim() || !Number.isInteger(amount) || amount < 1} type="submit" className={dialogSubmit}>{pending ? 'Saving…' : 'Save adjustment'}</button></footer></form></WorkspaceDialog>
}
