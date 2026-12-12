import 'server-only'
import { z } from 'zod'
import { anonymousClient } from './server'

interface PublicInvitation {
  reference: string
  status: 'active' | 'used' | 'revoked'
  full_name: string
  invitation_type: 'member' | 'guest'
  event_name: string
  association: string
  event_date: string | null
  event_time: string | null
  venue: string | null
}

export async function getPublicInvitation(token: string): Promise<PublicInvitation | null> {
  if (!z.uuid().safeParse(token).success) return null
  const { data, error } = await anonymousClient().rpc('public_invitation', { p_token: token })
  if (error) throw new Error('Unable to load invitation.')
  return data?.[0] ?? null
}

interface PublicEvent { name: string; association: string; event_date: string | null; event_time: string | null; venue: string | null }

export async function getPublicEvent(): Promise<PublicEvent | null> {
  const { data, error } = await anonymousClient().rpc('public_event')
  if (error) throw new Error('Unable to load event information.')
  return data?.[0] ?? null
}
