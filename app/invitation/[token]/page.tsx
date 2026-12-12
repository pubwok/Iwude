import Link from 'next/link'
import type { Metadata } from 'next'
import { InvitationDisplay } from '@/components/shared/invitation-card'
import { getPublicInvitation } from '@/services/supabase/rpc'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Invitation', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const result = await getPublicInvitation(token).then((invitation) => ({ invitation, failed: false })).catch(() => ({ invitation: null, failed: true }))
  const invitation = result.invitation
  return <main className="mx-auto max-w-2xl px-4 py-8">
    <Link href="/" className="text-xs text-muted-foreground">← Portal sign in</Link>
    <div className="mt-6">
      {invitation ? <InvitationDisplay
        event={{ name: invitation.event_name, association: invitation.association, date: invitation.event_date || 'To be announced', time: invitation.event_time || 'To be announced', venue: invitation.venue || 'To be announced' }}
        invitation={{ token, reference: invitation.reference, type: invitation.invitation_type, status: invitation.status }}
        invitee={invitation.full_name}
      /> : <p role="alert" className="text-center text-destructive">{result.failed ? 'Invitation service is unavailable. Try again shortly.' : 'Invitation unavailable. Contact your inviting member.'}</p>}
    </div>
  </main>
}
