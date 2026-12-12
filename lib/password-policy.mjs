import { z } from 'zod'

export const minimumPasswordLength = 6
export const maximumPasswordBytes = 72
export const passwordRequirements = `Use at least ${minimumPasswordLength} characters and no more than ${maximumPasswordBytes} bytes.`

export const newPasswordSchema = z.string().refine(
  (password) => Array.from(password).length >= minimumPasswordLength &&
    new TextEncoder().encode(password).length <= maximumPasswordBytes,
  { message: passwordRequirements },
)

/** @param {{ code?: string, message?: string } | null | undefined} error */
export function passwordPolicyError(error) {
  const message = error?.message ?? ''
  if (error?.code !== 'weak_password' && !(error?.code === 'validation_failed' && /password/i.test(message))) return undefined
  const minimum = message.match(/at least ([1-9]\d{0,2}) characters?/i)?.[1]
  return minimum
    ? `Supabase Auth requires at least ${minimum} characters for this project.`
    : 'Supabase Auth rejected this password under the project’s password policy. Choose a different password.'
}
