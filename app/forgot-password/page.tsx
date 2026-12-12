import { LoginPage } from '@/features/auth/login-page'
export default async function Page({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  return <LoginPage mode="forgot" reason={(await searchParams).reason}/>
}
