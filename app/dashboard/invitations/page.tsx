import { Workspace } from '@/services/supabase/workspace'
import { AdminWorkspace } from '@/features/admin/admin-workspace'
export default function Page() { return <Workspace roles={['administrator']}><AdminWorkspace section="invitations"/></Workspace> }
