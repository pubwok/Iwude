export function WorkspaceSkeleton({ records = false }: { records?: boolean }) {
  return <main aria-label="Loading workspace" aria-busy="true" className="mx-auto min-w-0 max-w-6xl space-y-4 p-4 motion-safe:animate-pulse sm:p-6">
    <div className="h-8 w-56 max-w-full rounded bg-muted"/>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[0,1,2,3].map((item) => <div key={item} className="h-24 rounded-lg bg-muted"/>)}</div>
    {records
      ? <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="h-9 bg-muted"/>
        {[0,1,2,3,4].map((row) => <div key={row} className="grid grid-cols-3 gap-3 border-t border-border px-3 py-4 sm:grid-cols-5">{[0,1,2].map((cell) => <div key={cell} className="h-3 rounded bg-muted"/>)}</div>)}
      </div>
      : <div className="h-64 rounded-lg bg-muted"/>}
  </main>
}
