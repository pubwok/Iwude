'use client'

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-lg p-8 text-center">
    <p role="alert" className="text-destructive">Unable to load this workspace. Please try again.</p>
    <button onClick={reset} className="mt-4 rounded-md border border-border px-3 py-2 text-sm">Try again</button>
  </main>
}
