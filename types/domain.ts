export type UserRole = 'administrator' | 'registration_officer' | 'association_member' | 'verification_officer'
export type MembershipStatus = 'active' | 'inactive'
export type InvitationStatus = 'active' | 'revoked' | 'used'
export type AttendanceStatus = 'expected' | 'checked_in'

export interface Event {
  id: string
  name: string
  association: string
  date: string
  time: string
  venue: string
  defaultAllocation: number
  allocationLimit: number
}
export interface User {
  id: string
  name: string
  email: string
  role: UserRole
  memberId?: string
  active: boolean
}
export interface Member {
  id: string
  reference: string
  title: string
  firstName: string
  lastName: string
  phone: string
  email?: string
  allocation: number
  consumedSlots: number
  status: MembershipStatus
  accountAccess: 'enabled' | 'disabled'
  onboardingStatus?: 'Password change required' | 'Access enabled' | 'Deactivated' | 'Access not set up'
  registeredAt: string
  registeredBy: string
  registeredById?: string
  remainingSlots: number
}
export interface Guest {
  id: string
  memberId: string
  title: string
  fullName: string
  phone?: string
  email?: string
  invitedAt: string
}
export interface Invitation {
  id: string
  reference: string
  token: string
  type: 'member' | 'guest'
  memberId: string
  guestId?: string
  status: InvitationStatus
  issuedAt: string
  cancelledAt?: string
}
export interface CheckIn {
  id: string
  invitationId: string
  checkedInAt: string
  verifiedBy: string
  reversedAt?: string
  reversedBy?: string
}
export interface ArchivedCheckIn {
  id: string
  reference: string
  type: 'member' | 'guest'
  name: string
  memberReference: string
  verifier: string
  checkedInAt: string
  reversedAt?: string
}
export interface AllocationAdjustment {
  id: string
  memberId: string
  previousAllocation: number
  newAllocation: number
  amount: number
  reason: string
  administrator: string
  createdAt: string
}
export interface AuditLog {
  id: string
  actorId: string
  actorName: string
  action: string
  targetId: string
  details: string
  createdAt: string
}
export interface RecentAdmission {
  reference: string
  full_name: string
  checked_in_at: string
  verifier: string
}

export interface EventState {
  recentAdmissions?: RecentAdmission[]
  archivedCheckIns?: ArchivedCheckIn[]
  event: Event
  users: User[]
  members: Member[]
  guests: Guest[]
  invitations: Invitation[]
  checkIns: CheckIn[]
  adjustments: AllocationAdjustment[]
  auditLogs: AuditLog[]
}

export interface MemberAccessDetails {
  name: string
  reference: string
  email: string
  allocation: number
  status: 'temporary' | 'activated' | 'unavailable'
  temporaryPassword?: string
  loginUrl: string
}
