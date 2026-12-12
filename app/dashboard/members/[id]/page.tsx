import { Workspace } from '@/services/supabase/workspace'
import { MemberDetails } from '@/features/members/member-details'
export default function Page() { return <Workspace roles={['administrator', 'registration_officer']}><MemberDetails/></Workspace> }
