'use client'

import { useEffect, useRef, useState } from 'react'
import { Copy, Download, Printer, Share2 } from 'lucide-react'
import QRCode from 'qrcode'
import { toBlob } from 'html-to-image'
import type { Event, EventState, Invitation } from '@/types/domain'
import { invitationName, memberName } from '@/lib/event'
import { downloadFile } from '@/lib/download'
import { CardShareActions, primaryShareButton, shareButton } from './card-share-actions'

export function InvitationCard({ state, invitation, onClose }: { state: EventState; invitation: Invitation; onClose?: () => void }) {
  const member = invitation.type === 'guest' ? state.members.find((item) => item.id === invitation.memberId) : undefined
  const name = invitationName(state, invitation.id)
  return <InvitationDisplay event={state.event} invitation={invitation} onClose={onClose} invitee={name} member={member ? memberName(member) : undefined}/>
}

export function InvitationDisplay({ event, invitation, invitee, member, onClose }: {
  event: Pick<Event, 'name' | 'date' | 'time' | 'venue' | 'association'>
  invitation: Pick<Invitation, 'token' | 'reference' | 'type' | 'status'>
  invitee: string
  member?: string
  onClose?: () => void
}) {
  const card = useRef<HTMLElement>(null)
  const qr = useRef<HTMLCanvasElement>(null)
  const [readyToken, setReadyToken] = useState('')
  const [exported, setExported] = useState<{ key: string; file: File }>()
  const [feedback, setFeedback] = useState({ message: '', error: false })
  const [fallback, setFallback] = useState(false)
  const path = `/invitation/${invitation.token}`
  useEffect(() => {
    const canvas = qr.current
    if (!canvas) return
    let live = true
    QRCode.toCanvas(canvas, new URL(path, window.location.origin).href, { width: 256, margin: 4, errorCorrectionLevel: 'M' })
      .then(() => { if (live) setReadyToken(invitation.token) })
      .catch(() => { if (live) setFeedback({ message: 'Unable to generate the QR code.', error: true }) })
    return () => { live = false }
  }, [path, invitation.token, invitation.status])
  const url = () => new URL(path, window.location.origin).href
  const waitingForQr = invitation.status === 'active' && readyToken !== invitation.token
  const imageKey = `${invitee}:${member ?? ""}:${invitation.token}:${invitation.reference}:${invitation.status}`
  const image = exported?.key === imageKey ? exported.file : undefined

  useEffect(() => {
    const node = card.current
    if (!node || waitingForQr) return
    let live = true
    void document.fonts.ready.then(() => toBlob(node, { pixelRatio: 2, skipFonts: true })).then((blob) => {
      if (!live) return
      if (!blob) throw new Error()
      setExported({ key: imageKey, file: new File([blob], `${invitation.reference}.png`, { type: 'image/png' }) })
    }).catch(() => {
      if (live) setFeedback({ message: 'Unable to prepare the invitation image. You can still share the link.', error: true })
    })
    return () => { live = false }
  }, [imageKey, waitingForQr, invitation.reference])

  function download() {
    if (!image) return
    const objectUrl = URL.createObjectURL(image)
    downloadFile(objectUrl, image.name)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }

  const shareText = () => `Your ${event.name} invitation · Reference ${invitation.reference}`
  function whatsapp() {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${shareText()}\n${url()}`)}`, '_blank', 'noopener,noreferrer')
  }

  async function share() {
    try {
      const data = { title: event.name, text: shareText(), url: url() }
      if (!navigator.share) { setFallback(true); return }
      if (image && navigator.canShare?.({ ...data, files: [image] })) {
        await navigator.share({ ...data, files: [image] })
      } else if (image && navigator.canShare?.({ files: [image] })) {
        await navigator.share({ title: data.title, files: [image] })
      } else {
        await navigator.share(data)
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setFallback(true)
      }
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url())
      setFeedback({ message: 'Invitation link copied.', error: false })
    } catch {
      setFeedback({ message: 'Unable to copy the invitation link.', error: true })
    }
  }
  return <div className={onClose ? 'flex min-h-0 flex-col' : 'mx-auto w-full max-w-2xl'}>
    <div className={onClose ? 'min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5' : 'pb-3'}><article ref={card} className="min-w-0 border border-accent/70 bg-primary px-6 py-8 text-primary-foreground shadow-lg sm:px-12 sm:py-10"><header className="flex flex-col items-center text-center"><span className="flex size-12 items-center justify-center rounded-full border border-accent font-serif text-base text-accent">EA</span><p className="mt-3 max-w-full text-[10px] font-semibold uppercase leading-[1.6] [overflow-wrap:anywhere] tracking-[.16em]">{event.association}</p></header><div className="mx-auto mt-7 h-px max-w-xs bg-accent/60"/><p className="mt-7 text-center text-[10px] uppercase tracking-[.25em] text-accent">{invitation.type === 'member' ? 'Association member invitation' : 'Personal guest invitation'}</p><h1 className="mt-3 text-center font-serif text-3xl leading-tight [overflow-wrap:anywhere] sm:text-4xl">{invitee}</h1><p className="mt-3 text-center font-serif text-xl italic text-primary-foreground/75">is invited to celebrate</p><h2 className="mt-4 text-center font-serif text-4xl leading-tight [overflow-wrap:anywhere] sm:text-5xl">{event.name === 'Iwude 2026' ? <>Iwude <span className="text-accent">2026</span></> : event.name}</h2><div className="my-7 grid grid-cols-3 border-y border-accent/40 py-4 text-center [overflow-wrap:anywhere] [&>div]:min-w-0 [&>div]:px-1.5"><div><p className="text-[9px] uppercase tracking-widest text-primary-foreground/55">Date</p><p className="mt-2 text-xs">{event.date}</p></div><div className="border-x border-accent/40"><p className="text-[9px] uppercase tracking-widest text-primary-foreground/55">Time</p><p className="mt-2 text-xs">{event.time}</p></div><div><p className="text-[9px] uppercase tracking-widest text-primary-foreground/55">Venue</p><p className="mt-2 text-xs">{event.venue}</p></div></div><div className="flex flex-col items-center gap-4 text-center">{invitation.status === 'active' && <canvas ref={qr} className="size-32 rounded-sm bg-white" aria-label="Invitation QR code"/>}
      {invitation.status !== 'active' && <p className="text-accent">{invitation.status === 'used' ? 'Already used for admission' : 'Invitation cancelled'}</p>}<p className="break-all font-mono text-sm tracking-widest">{invitation.reference}</p><p className="text-[10px] text-primary-foreground/70 [overflow-wrap:anywhere]">{invitation.status === 'active' ? 'Admits one · ' : ''}{member ? `Invited by ${member}` : invitation.type === 'guest' ? 'Guest invitation' : 'Association member'}</p></div></article>
    </div>
    {invitation.status === 'active' && <div className="mx-auto flex w-full max-w-md items-center gap-2 p-2 print:hidden">
      <a href={path} className="min-w-0 flex-1 truncate text-xs underline">{readyToken === invitation.token ? url() : path}</a>
      <button type="button" onClick={copy} aria-label="Copy invitation link" title="Copy invitation link" className={shareButton}><Copy size={16} aria-hidden="true"/></button>
    </div>}
    <CardShareActions inDialog={Boolean(onClose)}>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {invitation.status === 'active' && <button type="button" onClick={share} className={primaryShareButton}><Share2 size={16} aria-hidden="true"/>Share invitation</button>}
        <button type="button" onClick={download} disabled={!image} className={shareButton}><Download size={14} aria-hidden="true"/>Download invitation</button>
        {onClose ? <button type="button" onClick={onClose} className={shareButton}>Close</button> :
          <button type="button" onClick={() => window.print()} disabled={waitingForQr} className={shareButton}><Printer size={14} aria-hidden="true"/>Print / Save PDF</button>}
      </div>
      {invitation.status === 'active' && !fallback && readyToken === invitation.token && <p className="mt-1 text-center text-xs text-muted-foreground">{image && navigator.canShare?.({ files: [image] }) ? "Share the invitation image" : "Share the public invitation link"}</p>}
      {invitation.status === 'active' && fallback && <p className="mt-2 text-center text-xs">
        <button type="button" onClick={whatsapp} className="font-semibold underline">Share public link via WhatsApp</button> or download the image and attach it yourself.
      </p>}
      {feedback.message && <p role={feedback.error ? 'alert' : 'status'} className={`mt-2 text-center text-xs ${feedback.error ? 'text-destructive' : 'text-success'}`}>{feedback.message}</p>}
    </CardShareActions>
  </div>
}
