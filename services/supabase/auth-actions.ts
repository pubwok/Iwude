'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { newPasswordSchema, passwordPolicyError } from '@/lib/password-policy.mjs'
import { routeForRole } from '@/lib/event'
import { identity } from './auth'
import { adminClient } from './admin'
import { completeMemberPassword } from './member-credentials'
import { anonymousClient, serverClient } from './server'

const emailSchema = z.string().trim().email().max(254)
export interface AuthFeedback { error?: string; success?: string }

export async function login(_: AuthFeedback, form: FormData): Promise<AuthFeedback> {
  const email = emailSchema.safeParse(form.get('email'))
  const password = z.string().min(1).max(256).safeParse(form.get('password'))
  if (!email.success || !password.success) return { error: 'Enter your email address and password.' }
  let destination: string
  try {
    const limit = await adminClient().rpc('allow_portal_password_attempt', { p_email: email.data })
    if (limit.error) return { error: 'Unable to sign in right now. Please try again.' }
    if (limit.data !== true) return { error: 'Sign-in failed. Check your email and password, or try again later.' }
    const db = await serverClient(true)
    const { error } = await db.auth.signInWithPassword({ email: email.data, password: password.data })
    if (error) {
      if (error.status === 429) return { error: 'Too many attempts. Please wait and try again.' }
      return { error: 'Sign-in failed. Check your email and password, or try again later.' }
    }
    const { user, mustChangePassword } = await identity(true)
    if (!user) {
      await db.auth.signOut({ scope: 'local' })
      return { error: 'This account has no active portal access. Contact the planning committee.' }
    }
    const jar = await cookies()
    jar.delete('iwude-recovery')
    destination = mustChangePassword ? '/change-password' : routeForRole(user.role)
  } catch {
    return { error: 'Unable to sign in right now. Please try again.' }
  }
  redirect(destination)
}

export async function forgotPassword(_: AuthFeedback, form: FormData): Promise<AuthFeedback> {
  const email = emailSchema.safeParse(form.get('email'))
  if (!email.success) return { error: 'Enter a valid email address.' }
  try {
    const { error } = await anonymousClient().auth.resetPasswordForEmail(email.data)
    if (error && error.status !== 404) return { error: 'Unable to send recovery email right now. Please try again later.' }
    return { success: 'If the account exists, check your email for a password setup link.' }
  } catch {
    return { error: 'Password recovery is temporarily unavailable.' }
  }
}

export async function resetPassword(_: AuthFeedback, form: FormData): Promise<AuthFeedback> {
  const password = newPasswordSchema.safeParse(form.get('password'))
  if (!password.success) return { error: password.error.issues[0].message }
  if (password.data !== form.get('confirm')) return { error: 'Enter matching passwords.' }
  try {
    const { db, user, mustChangePassword, credentialVersion } = await identity(true)
    const jar = await cookies()
    if (!user || !await recoverySessionMatches(db, jar.get('iwude-recovery')?.value)) return { error: 'This recovery session expired. Request a new recovery email.' }
    if (mustChangePassword) {
      if (!credentialVersion) return { error: 'Unable to verify your onboarding session.' }
      const result = await completeMemberPassword(db, user.id, credentialVersion, password.data)
      if (result.error) return result
    } else {
      const { error } = await db.auth.updateUser({ password: password.data })
      if (error) return { error: passwordPolicyError(error) ?? 'Unable to set that password. Please try again.' }
    }
    jar.delete('iwude-recovery')
    await db.auth.signOut()
  } catch {
    return { error: 'Unable to reset the password right now.' }
  }
  redirect('/?reason=reset')
}

async function recoverySessionMatches(db: Awaited<ReturnType<typeof serverClient>>, marker?: string) {
  const { data } = await db.auth.getClaims()
  return Boolean(marker && marker === data?.claims.session_id)
}

export async function logout(): Promise<AuthFeedback> {
  try {
    const db = await serverClient(true)
    const { error } = await db.auth.signOut({ scope: 'local' })
    if (error) return { error: 'Unable to sign out. Please try again.' }
    const jar = await cookies()
    jar.delete('iwude-recovery')
  } catch {
    return { error: 'Unable to sign out. Please try again.' }
  }
  redirect('/')
}

export async function confirmRecovery(_: AuthFeedback, form: FormData): Promise<AuthFeedback> {
  const token = z.string().regex(/^[a-zA-Z0-9_-]{20,256}$/).safeParse(form.get('token_hash'))
  if (!token.success) return { error: 'This recovery link is invalid.' }
  try {
    const db = await serverClient(true)
    const { error } = await db.auth.verifyOtp({ token_hash: token.data, type: 'recovery' })
    if (error) return { error: 'The recovery link is expired or has already been used.' }
    const { user } = await identity(true)
    const { data } = await db.auth.getClaims()
    const sessionId = data?.claims.session_id
    if (!user || typeof sessionId !== 'string') {
      await db.auth.signOut({ scope: 'local' })
      return { error: 'This account has no active portal access.' }
    }
    const jar = await cookies()
    jar.set('iwude-recovery', sessionId, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
      path: '/', maxAge: 900,
    })
  } catch {
    return { error: 'Unable to confirm recovery right now.' }
  }
  redirect('/reset-password')
}


export async function changeInitialPassword(_: AuthFeedback, form: FormData): Promise<AuthFeedback> {
  const password = newPasswordSchema.safeParse(form.get('password'))
  if (!password.success) return { error: password.error.issues[0].message }
  if (password.data !== form.get('confirm')) return { error: 'Enter matching passwords.' }
  let destination = '/?reason=reset'
  try {
    const { db, user, mustChangePassword, credentialVersion } = await identity(true)
    if (user?.role !== 'association_member' || !mustChangePassword || !credentialVersion) {
      return { error: 'Sign in again to verify your password-change session.' }
    }
    const result = await completeMemberPassword(db, user.id, credentialVersion, password.data)
    if (result.error) return result
    // Auth Admin revokes preceding sessions. Sign in with the replacement to
    // obtain a new session that passes the database cutover check.
    const signedIn = await db.auth.signInWithPassword({ email: user.email, password: password.data }).catch(() => null)
    if (signedIn && !signedIn.error) destination = '/member'
  } catch {
    return { error: 'Unable to confirm the password change. Try signing in again.' }
  }
  redirect(destination)
}
