import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function RecordsTable({ label, columns, numeric = [], actions = false, children, empty, className }: {
  label: string
  columns: string[]
  numeric?: string[]
  actions?: boolean
  children: ReactNode
  empty?: string
  className?: string
}) {
  return <>
    <div role="region" aria-label={label} tabIndex={0} className="min-w-0 max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring">
      <table className={cn('records-table w-full text-left text-xs', className)}>
        <thead><tr>{columns.map((column) => <th key={column} scope="col" className={numeric.includes(column) ? 'text-right' : undefined}>{column}</th>)}{actions && <th scope="col" className="row-actions-cell">Actions</th>}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
    {empty && <p className="p-6 text-center text-sm text-muted-foreground">{empty}</p>}
  </>
}

export function TableReference({ value }: { value?: string }) {
  return value
    ? <span title={value} className="block max-w-36 truncate font-mono focus-visible:whitespace-normal focus-visible:break-all" tabIndex={value.length > 18 ? 0 : undefined}>{value}</span>
    : <span className="text-muted-foreground">—</span>
}

export function StatusBadge({ status }: { status?: string }) {
  if (!status) return <>—</>
  const positive = ['active', 'enabled', 'checked in', 'used'].includes(status)
  const negative = ['disabled', 'revoked'].includes(status)
  return <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium capitalize', positive ? 'bg-success/10 text-success' : negative ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>{status === 'revoked' ? 'Cancelled' : status}</span>
}
