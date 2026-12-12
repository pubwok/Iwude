import { MemberHeader } from '@/features/member/member-header'
import { Workspace } from '@/services/supabase/workspace'
export default function Layout({ children }: { children: React.ReactNode }) {
  return <Workspace roles={['association_member']}><MemberHeader/>{children}</Workspace>
}
