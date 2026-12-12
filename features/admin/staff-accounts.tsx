'use client'

import { KeyRound, ShieldCheck, UserCheck, UserMinus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEvent } from '@/providers/event-provider'
import { type StaffRole } from '@/lib/event'

import Link from 'next/link'
import { RowActions } from '@/components/shared/row-actions'
import { RecordsTable, StatusBadge } from '@/components/shared/records-table'
import { WorkspaceDialog, dialogCancel, dialogFooter, dialogForm, dialogSubmit } from '@/components/shared/workspace-dialog'

const staffSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name.').max(80),
  email: z.string().trim().email('Enter a valid email address.'),
  role: z.enum(['administrator', 'registration_officer', 'verification_officer']),
})
type StaffForm = z.infer<typeof staffSchema>

const staffRoles: { value: StaffRole; label: string }[] = [
  { value: 'administrator', label: 'Administrator' },
  { value: 'registration_officer', label: 'Registration officer' },
  { value: 'verification_officer', label: 'Verification officer' },
]

export function StaffAccounts() {
  const { state, currentUser, update, pending } = useEvent()
  const [roleEdit, setRoleEdit] = useState<{ id: string; name: string; role: StaffRole } | null>(null)
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState({ message: '', error: false })
  const form = useForm<StaffForm>({
    resolver: zodResolver(staffSchema),
    defaultValues: { name: '', email: '', role: 'registration_officer' },
  })
  const showNotice = (message: string, error = false) => setNotice({ message, error })
  const submit = form.handleSubmit(async (values) => {
    try {
      await update('createStaff', values)
      setOpen(false)
      form.reset()
      showNotice('Staff account created. Ask them to use Forgot password to set up access.')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Unable to create staff account.', true)
    }
  })
  const changeRole = async (userId: string, role: StaffRole) => {
    try {
      await update('setRole', { id: userId, role })
      setRoleEdit(null)
      showNotice('Staff role updated.')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Unable to update staff role.', true)
    }
  }
  const changeAccess = async (userId: string, active: boolean) => {
    try {
      await update('setAccess', { id: userId, member: false, active })
      showNotice(active ? 'Staff access activated.' : 'Staff access deactivated.')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Unable to update staff access.', true)
    }
  }
  const resetAccess = async (id: string) => {
    try {
      await update('resetAccess', { id, member: false })
      showNotice('Password recovery email requested.')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Unable to reset access.', true)
    }
  }
  const staff = state.users.filter((user) => user.role !== 'association_member')

  return <>
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-semibold">Staff accounts</h2>
          <p className="mt-1 text-xs text-muted-foreground">Manage role assignments and portal access.</p>
        </div>
        <button onClick={() => { setNotice({ message: '', error: false }); form.reset(); setOpen(true) }} className="rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Add staff account</button>
      </header>
      {notice.message && <p role={notice.error ? "alert" : "status"} className={`border-b border-border px-4 py-2 text-xs ${notice.error ? "text-destructive" : "text-success"}`}>{notice.message}</p>}
      <RecordsTable label="Staff accounts" columns={['Name','Email','Role','Access']} actions className="min-w-[570px]" empty={!staff.length ? 'No staff accounts found.' : undefined}>
        {staff.map((user) => {
          const ownAccount = user.id === currentUser.id
          return <tr key={user.id}>
            <td className="font-medium">{user.name}{ownAccount && <span className="ml-2 text-[10px] text-muted-foreground">You</span>}</td>
            <td className="max-w-52 break-all">{user.email}</td>
            <td>{staffRoles.find((role) => role.value === user.role)?.label}</td>
            <td><StatusBadge status={user.active ? 'active' : 'disabled'}/></td>
            <td className="row-actions-cell">{user.memberId ? <Link className="text-xs underline" href={`/dashboard/members/${user.memberId}`}>Manage member</Link> : <RowActions name={user.name} groups={[
              { items: [
                !ownAccount && { label: 'Change staff role', icon: ShieldCheck, disabled: pending, opensDialog: true, run: () => {
                  setNotice({ message: '', error: false })
                  setRoleEdit({ id: user.id, name: user.name, role: user.role as StaffRole })
                } },
                { label: 'Reset access', icon: KeyRound, disabled: pending || !user.active, run: () => void resetAccess(user.id) },
              ] },
              { items: [!ownAccount && (user.active
                ? { label: 'Deactivate staff account', icon: UserMinus, disabled: pending, confirm: { description: `${user.name} will lose staff access until reactivated.`, run: async () => {
                  await update('setAccess', { id: user.id, member: false, active: false })
                  showNotice('Staff access deactivated.')
                } } }
                : { label: 'Activate staff account', icon: UserCheck, disabled: pending, run: () => void changeAccess(user.id, true) })] },
            ]}/>}</td>
          </tr>
        })}
      </RecordsTable>
    </section>
    {roleEdit && <WorkspaceDialog title="Change staff role" description={roleEdit.name} pending={pending} onClose={() => setRoleEdit(null)}>
      <form className={dialogForm} onSubmit={(event) => { event.preventDefault(); void changeRole(roleEdit.id, roleEdit.role) }}>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Role
          <select value={roleEdit.role} onChange={(event) => setRoleEdit({ ...roleEdit, role: event.target.value as StaffRole })} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground">
            {staffRoles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
          </select>
        </label>
        {notice.error && <p role="alert" className="text-xs text-destructive">{notice.message}</p>}
        <footer className={dialogFooter}>
          <button type="button" disabled={pending} onClick={() => setRoleEdit(null)} className={dialogCancel}>Cancel</button>
          <button type="submit" disabled={pending} className={dialogSubmit}>{pending ? 'Saving…' : 'Save role'}</button>
        </footer>
      </form>
    </WorkspaceDialog>}
    {open && <WorkspaceDialog title="Add staff account" description="The staff member can set a password using their registered email address." pending={pending} onClose={() => setOpen(false)}>
        {notice.error && <p role="alert" className="px-5 pt-3 text-xs text-destructive">{notice.message}</p>}<form onSubmit={submit} className={dialogForm}>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Full name
            <input {...form.register('name')} autoComplete="name" className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" />
            {form.formState.errors.name && <span className="text-xs text-destructive">{form.formState.errors.name.message}</span>}
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Email
            <input {...form.register('email')} type="email" autoComplete="email" className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" />
            {form.formState.errors.email && <span className="text-xs text-destructive">{form.formState.errors.email.message}</span>}
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Role
            <select {...form.register('role')} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground">{staffRoles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select>
          </label>
          <footer className={dialogFooter}>
            <button type="button" onClick={() => setOpen(false)} disabled={pending} className={dialogCancel}>Cancel</button>
            <button disabled={pending} type="submit" className={dialogSubmit}>{pending ? 'Creating…' : 'Create account'}</button>
          </footer>
        </form>
    </WorkspaceDialog>}
  </>
}
