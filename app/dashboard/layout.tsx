import { Toaster } from 'sonner'
import { requireUser } from '@/services/supabase/auth'
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireUser(['administrator', 'registration_officer'])
  return <>{children}<Toaster position="top-right" toastOptions={{ style: { background: 'var(--card)', color: 'var(--card-foreground)', borderColor: 'var(--border)' } }}/></>
}
