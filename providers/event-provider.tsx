'use client'

import { createContext, useContext, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { EventState, MemberAccessDetails, User } from '@/types/domain'
import { mutate, type MemberAccessOperation, type Operation } from '@/services/supabase/event-actions'

type EventContextValue = {
  state: EventState
  currentUser: User
  pending: boolean
  issueMemberAccess: (operation: MemberAccessOperation, input: unknown) => Promise<MemberAccessDetails>
  update: (operation: Operation, input: unknown) => Promise<string | undefined>
}
const EventContext = createContext<EventContextValue | null>(null)

export function EventProvider({ children, state, currentUser }: { children: React.ReactNode; state: EventState; currentUser: User }) {
  const router = useRouter()
  const inFlight = useRef(false)
  const [pending, setPending] = useState(false)
  async function run(operation: Operation, input: unknown) {
    if (inFlight.current) throw new Error('Please wait for the current request.')
    inFlight.current = true
    setPending(true)
    try {
      const result = await mutate(operation, input)
      if (result.error) throw new Error(result.error)
      if (operation !== 'shareMemberAccessCard') router.refresh()
      return result
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }
  async function update(operation: Operation, input: unknown) {
    return (await run(operation, input)).id
  }

  async function issueMemberAccess(operation: MemberAccessOperation, input: unknown) {
    const result = await run(operation, input)
    if (!result.access) throw new Error('Member access could not be verified.')
    return result.access
  }

  return <EventContext.Provider value={{ state, currentUser, update, issueMemberAccess, pending }}>{children}</EventContext.Provider>
}

export function useEvent() {
  const value = useContext(EventContext)
  if (!value) throw new Error('Event workspace is unavailable.')
  return value
}
