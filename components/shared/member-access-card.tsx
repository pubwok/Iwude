'use client'

import { useEffect, useRef, useState } from 'react'
import { Copy, Download, MessageCircle, Share2 } from 'lucide-react'
import { toBlob } from 'html-to-image'
import { Button } from '@/components/ui/button'
import { downloadFile } from '@/lib/download'
import { portalWhatsAppUrl } from '@/lib/member-access-sharing.mjs'
import type { MemberAccessDetails } from '@/types/domain'
import { CardShareActions, primaryShareButton, shareButton } from './card-share-actions'

type Props = { access: MemberAccessDetails; onDone: () => void }

export function MemberAccessCard({ access, onDone }: Props) {
  const artwork = useRef<HTMLElement>(null)
  const [exported, setExported] = useState<{ file: File; status: MemberAccessDetails['status'] } | null>(null)
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>()
  const status = access.status
  const image = exported?.status === status ? exported.file : null
  const password = status === 'temporary' ? access.temporaryPassword : undefined
  const instructions = status === 'activated'
    ? 'Your account is activated. Sign in using your personal password.'
    : status === 'unavailable' ? 'The earlier temporary password cannot be retrieved. Ask an administrator to reset access.'
    : 'Change this temporary password when you first sign in.'
  const confidentiality = 'Confidential. Share privately with the intended member only.'
  const loginDetails = [
    'Egbe Ajiroba Adimula Ile Ijesa · Iwude 2026',
    'Member Portal Access',
    `Member: ${access.name}`,
    `Membership reference: ${access.reference}`,
    `Login email: ${access.email}`,
    ...(password ? [`Temporary password: ${password}`] : []),
    `Guest allocation: ${access.allocation}`,
    `Sign in: ${access.loginUrl}`,
    instructions,
    confidentiality,
  ].join('\n')

  useEffect(() => {
    const node = artwork.current
    if (!node) return
    let cancelled = false
    void document.fonts.ready.then(() => toBlob(node, { pixelRatio: 3, skipFonts: true })).then((blob) => {
      if (cancelled) return
      if (!blob) throw new Error()
      setExported({ file: new File([blob], 'iwude-member-portal-access.png', { type: 'image/png' }), status })
    }).catch(() => {
      if (!cancelled) setFeedback({ message: 'Could not prepare the PNG. You can still copy or share the login details.', error: true })
    })
    return () => { cancelled = true }
  }, [access, status])

  const canShareFile = Boolean(image && typeof navigator.share === 'function' && navigator.canShare?.({ files: [image] }))

  function download() {
    if (!image) return
    const url = URL.createObjectURL(image)
    downloadFile(url, image.name)
    // Delay revocation for browsers that resolve the download after the click.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function share() {
    if (!image || !canShareFile) { whatsapp(); return }
    try {
      await navigator.share({ files: [image], title: 'Iwude 2026 · Member Portal Access' })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setFeedback({ message: 'Device sharing failed. Download the PNG to share it manually.', error: true })
      }
    }
  }

  function whatsapp() {
    // WhatsApp's click-to-chat takes text in the URL. Credential-bearing text
    // must never appear there. Open WhatsApp with a non-sensitive message only.
    window.open(portalWhatsAppUrl(access.loginUrl), '_blank', 'noopener,noreferrer')
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(loginDetails)
      setFeedback({ message: 'Login details copied. Paste them only in a private message.', error: false })
    } catch {
      setFeedback({ message: 'Could not copy the login details. Use the PNG download instead.', error: true })
    }
  }

  return <div className="flex min-h-0 flex-col">
    <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-5">
    <article ref={artwork} className="min-w-0 rounded-lg border border-[#C5A059] bg-[#123B2A] px-5 py-5 text-[#FAF9F6] sm:px-7">
      <header className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
        <span aria-hidden="true" className="grid size-10 place-items-center rounded-full border border-[#C5A059] font-serif leading-none text-[#E4C582]">EA</span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="m-0 text-[11px] leading-[1.5] font-semibold tracking-wider text-[#FAF9F6] [overflow-wrap:anywhere] [font-family:Arial,sans-serif]">EGBE AJIROBA ADIMULA ILE IJESA</p>
          <p className="m-0 text-xs leading-[1.5] text-[#E4C582] [font-family:Arial,sans-serif]">Iwude 2026</p>
        </div>
      </header>
      <div aria-hidden="true" className="mb-4 mt-5 border-t border-[#C5A059]/60"/>
      <h3 className="font-serif text-3xl font-semibold">Member Portal Access</h3>
      <p className="mt-1 text-sm leading-relaxed font-semibold [overflow-wrap:anywhere] text-[#E4C582]">{access.name}</p>
      <dl className="mt-4 grid min-w-0 gap-2 rounded-lg bg-[#FAF9F6] p-3 text-[#17251D] sm:grid-cols-[repeat(2,minmax(0,1fr))]">
        <div><dt className="text-[11px] text-[#526058]">Membership reference</dt><dd className="break-all font-mono text-sm">{access.reference}</dd></div>
        <div><dt className="text-[11px] text-[#526058]">Assigned guest allocation</dt><dd className="text-sm font-semibold tabular-nums">{access.allocation}</dd></div>
        <div className="sm:col-span-2"><dt className="text-[11px] text-[#526058]">Login email</dt><dd className="text-sm [overflow-wrap:anywhere]">{access.email}</dd></div>
        {password && <div className="sm:col-span-2">
          <dt className="text-[11px] text-[#526058]">Temporary password</dt>
          <dd className="break-all font-mono text-sm font-semibold">{password}</dd>
        </div>}
        <div className="sm:col-span-2"><dt className="text-[11px] text-[#526058]">Portal sign-in</dt><dd className="text-xs [overflow-wrap:anywhere]">{access.loginUrl}</dd></div>
      </dl>
      <p className="mt-3 text-xs font-semibold">{instructions}</p>
      <p className="mt-1 text-[11px] text-[#E4C582]">{confidentiality}</p>
    </article>
    {password && <p className="text-xs text-muted-foreground">Share the card privately. Downloaded copies and messages stay outside the portal’s control.</p>}
    <p className="text-xs text-muted-foreground">WhatsApp opens with the portal link. Attach the downloaded card or paste the copied details in your private chat.</p>
    </div>
    <CardShareActions inDialog>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <button type="button" onClick={share} className={primaryShareButton}><Share2 size={16} aria-hidden="true"/>{canShareFile ? 'Share access card' : 'Share via WhatsApp'}</button>
        <button type="button" className={shareButton} disabled={!image} onClick={download}><Download size={14} aria-hidden="true"/>Download access card</button>
        <button type="button" className={shareButton} onClick={copy}><Copy size={14} aria-hidden="true"/>Copy login details</button>
        {canShareFile && <button type="button" className={shareButton} onClick={whatsapp}><MessageCircle size={14} aria-hidden="true"/>WhatsApp</button>}
        <Button type="button" variant="ghost" className="min-h-11" onClick={onDone}>Done</Button>
      </div>
      {feedback && <p role={feedback.error ? 'alert' : 'status'} className={`mt-2 text-center text-xs ${feedback.error ? 'text-destructive' : 'text-success'}`}>{feedback.message}</p>}
    </CardShareActions>
  </div>
}
