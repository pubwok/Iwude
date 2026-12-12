import { Workspace } from '@/services/supabase/workspace'
export default function Layout({ children }: { children: React.ReactNode }) {
  return <Workspace roles={['administrator','verification_officer']} scanner>{children}</Workspace>
}
