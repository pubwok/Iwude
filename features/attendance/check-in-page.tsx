'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Camera, Check, CircleAlert, Search, ShieldCheck } from 'lucide-react'
import jsQR from 'jsqr'
import { useEvent } from '@/providers/event-provider'
import { SignOutButton } from '@/features/auth/sign-out-button'
import { verifyInvitation, type Verification } from '@/services/supabase/event-actions'
import { ThemeToggle } from '@/components/event/theme-toggle'

export function CheckInPage() {
  const { state, currentUser, update, pending } = useEvent()
  const [legacy, setLegacy] = useState(false)
  const [search, setSearch] = useState('')
  const [invitation, setInvitation] = useState<Verification | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState(false)
  const [looking, setLooking] = useState(false)
  const [camera, setCamera] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const busy = useRef(false)
  const video = useRef<HTMLVideoElement>(null)
  const scanner = useRef<(value: string) => void>(undefined)

  async function find(value: string) {
    if (busy.current || pending) return
    busy.current = true
    setLooking(true)
    setMessage('')
    setSuccess(false)
    setInvitation(null)
    setInvalid(false)
    try {
      const result = await verifyInvitation(value)
      if (result.error) setMessage(result.error)
      else {
        setInvitation(result.invitation ?? null)
        setInvalid(!result.invitation)
      }
    } catch {
      setMessage('Unable to verify the invitation. Try again.')
    } finally {
      busy.current = false
      setLooking(false)
    }
  }

  useEffect(() => {
    scanner.current = (value) => {
      setCamera(false)
      void find(value)
    }
  })

  useEffect(() => {
    if (!camera) return
    let stream: MediaStream | undefined
    let frame = 0
    let stopped = false
    let lastScan = 0
    const element = video.current
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const fail = () => {
      if (stopped) return
      setCameraError('Camera is unavailable. Check camera permissions or enter the invitation reference.')
      setCamera(false)
    }
    function scan(now: number) {
      if (stopped || !element || !context) return
      if (now - lastScan > 140 && element.videoWidth > 0 && element.readyState >= 2) {
        lastScan = now
        canvas.width = Math.min(640, element.videoWidth)
        canvas.height = Math.round(element.videoHeight * canvas.width / element.videoWidth)
        context.drawImage(element, 0, 0, canvas.width, canvas.height)
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
        const result = jsQR(pixels.data, pixels.width, pixels.height)
        if (result) {
          scanner.current?.(result.data)
          return
        }
      }
      frame = requestAnimationFrame(scan)
    }
    async function open() {
      if (!element || !context || !navigator.mediaDevices?.getUserMedia) { fail(); return }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (stopped) { stream.getTracks().forEach((track) => track.stop()); return }
        element.srcObject = stream
        await element.play()
        if (!stopped) frame = requestAnimationFrame(scan)
      } catch {
        fail()
      }
    }
    void open()
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((track) => track.stop())
      if (element) element.srcObject = null
    }
  }, [camera])

  async function confirm() {
    if (invitation?.status !== 'active' || busy.current || pending) return
    busy.current = true
    setMessage('')
    try {
      await update('confirmCheckIn', { id: invitation.id })
      setInvitation({ ...invitation, status: 'used' })
      setSuccess(true)
      setMessage('Admission recorded successfully.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to record admission.')
    } finally {
      busy.current = false
    }
  }

  const status = success ? 'Check-in successful' : invalid ? 'Invalid invitation' : invitation?.status === 'revoked' ? 'Invitation cancelled' : invitation?.status === 'used' ? 'Already checked in' : 'Valid invitation'
  return <main className="min-h-screen bg-muted/30 text-foreground">
    <header className="bg-primary text-primary-foreground">
      <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
        <div><Link href={currentUser.role === 'administrator' ? '/dashboard' : '/check-in'} className="text-xs font-semibold">{state.event.name}</Link>
          <p className="mt-0.5 text-[10px] text-primary-foreground/70">Entrance verification · {currentUser.name}</p></div>
        <div className="flex items-center gap-3"><SignOutButton className="text-xs">Sign out</SignOutButton><ThemeToggle/></div>
      </div>
    </header>
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5 sm:py-8">
      <div><p className="text-xs font-semibold uppercase tracking-[.15em] text-success">Admission desk</p>
        <h1 className="mt-1 text-2xl font-semibold">Verify invitation</h1>
        <p className="mt-1 text-sm text-muted-foreground">Scan a QR code or enter an invitation reference. Confirm admission after reviewing the result.</p></div>
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-9 items-center justify-center rounded-md bg-secondary text-primary"><Camera size={17}/></span>
          <h2 className="text-sm font-semibold">QR scanner</h2>
          <button disabled={looking || pending} onClick={() => { setCameraError(''); setCamera((value) => !value) }} className="ml-auto rounded-md border border-border px-3 py-2 text-xs">{camera ? 'Stop camera' : 'Start camera'}</button>
        </div>
        {camera && <video ref={video} muted playsInline aria-label="Camera preview" className="mt-4 max-h-72 w-full rounded-md bg-black"/>}
        {cameraError && <p role="alert" className="mt-3 text-xs text-destructive">{cameraError}</p>}
        <form onSubmit={(event) => { event.preventDefault(); setCamera(false); void find(search) }} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <label className="min-w-0 flex-1 text-sm">
            {legacy ? 'Older reference, token or invitation link' : '10-digit invitation reference'}
            <input required inputMode={legacy ? 'text' : 'numeric'} maxLength={legacy ? 500 : 10}
              pattern={legacy ? undefined : '[0-9]{10}'} autoComplete="off" spellCheck={false}
              onPaste={(event) => {
                if (legacy) return
                const code = event.clipboardData.getData('text').trim()
                if (/^[0-9]{10}$/.test(code)) {
                  event.preventDefault()
                  setSearch(code)
                }
              }}
              value={search} onChange={(event) => setSearch(legacy ? event.target.value : event.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
              placeholder={legacy ? 'Paste an older reference or link' : 'e.g. 5839204716'}
              className="mt-1 block h-11 w-full rounded-md border border-input bg-background px-3 text-base tabular-nums"/>
          </label>
          <button disabled={looking || pending} className="inline-flex min-h-11 items-center justify-center gap-2 self-end rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Search size={16}/>{looking ? 'Verifying…' : 'Verify invitation'}</button>
        </form>
        <button type="button" onClick={() => { setLegacy(!legacy); setSearch('') }} className="min-h-11 text-sm text-success underline underline-offset-4">
          {legacy ? 'Enter a 10-digit reference' : 'Use an older reference or link'}
        </button>
      </section>
      {(invalid || invitation) && <section role="status" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          {invitation?.status === 'active' || success ? <ShieldCheck className="text-success" size={21}/> : <CircleAlert className="text-destructive" size={21}/>}
          <div className="flex-1"><h2 className={`text-sm font-semibold ${invalid || invitation?.status === 'revoked' ? 'text-destructive' : ''}`}>{status}</h2>
            {invitation && <dl className="mt-4 grid grid-cols-2 gap-3 rounded-md border border-border p-3 sm:grid-cols-3">
              {[['Name', invitation.full_name], ['Reference', invitation.reference], ['Type', invitation.invitation_type], ['Invitation status', invitation.status], ['Admission', invitation.status === 'active' ? 'Permitted' : 'Unavailable']].map(([key, value]) =>
                <div key={key}><dt className="text-[9px] uppercase text-muted-foreground">{key}</dt><dd className="mt-1 [overflow-wrap:anywhere] text-xs font-medium">{value}</dd></div>)}
            </dl>}
            {invitation?.checked_in_at && <p className="mt-3 text-xs text-muted-foreground">Previous entry {new Date(invitation.checked_in_at).toLocaleString()}</p>}
            {invitation?.status === 'active' && <button disabled={pending} onClick={confirm} className="mt-4 inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50"><Check size={14}/>{pending ? 'Recording…' : 'Confirm check-in'}</button>}
          </div>
        </div>
      </section>}
      {message && <p role={success ? 'status' : 'alert'} className={`text-sm ${success ? 'text-success' : 'text-destructive'}`}>{message}</p>}
      <section className="rounded-lg border border-border bg-card">
        <header className="border-b border-border px-4 py-3"><h2 className="text-sm font-semibold">Recent check-ins</h2></header>
        {state.recentAdmissions?.length ? state.recentAdmissions.map((entry) =>
          <div key={entry.reference} className="flex justify-between gap-3 border-b border-border px-4 py-3 last:border-0">
            <div><p className="text-sm font-medium [overflow-wrap:anywhere]">{entry.full_name}</p><p className="break-all font-mono text-[10px] text-muted-foreground">{entry.reference}</p></div>
            <div className="text-right text-xs"><p>{new Date(entry.checked_in_at).toLocaleTimeString()}</p><p className="text-muted-foreground">{entry.verifier}</p></div>
          </div>
        ) : <p className="p-4 text-xs text-muted-foreground">No check-ins recorded.</p>}
      </section>
    </div>
  </main>
}
