'use client'

import { useId, useState } from 'react'
import { Combobox } from '@base-ui/react/combobox'
import { ChevronsUpDown } from 'lucide-react'
import { customTitle, isCatalogTitle, matchesTitle, noTitle, searchableGroups, titleGroups } from '@/lib/titles.mjs'

type Props = { value: string; onChange: (title: string) => void; error?: string }

export function TitleSelect({ value, onChange, error }: Props) {
  const id = useId()
  const [custom, setCustom] = useState(Boolean(value && !isCatalogTitle(value)))
  const [query, setQuery] = useState('')
  const selected = custom ? customTitle : value || noTitle
  return <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
    <span id={id}>Title</span>
    <Combobox.Root<string> items={query.trim() ? searchableGroups : titleGroups} filter={matchesTitle} autoHighlight
      inputValue={query} onInputValueChange={setQuery} onOpenChange={() => setQuery('')}
      value={null} onValueChange={next => {
        if (!next) return
        setCustom(next === customTitle)
        onChange(next === customTitle ? (custom ? value : '') : next === noTitle ? '' : next)
      }}>
      <Combobox.Trigger aria-labelledby={id + ' ' + id + '-value'}
        className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1 text-left text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring">
        <span id={id + '-value'}>{selected}</span><ChevronsUpDown size={14} aria-hidden/>
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} collisionPadding={10} className="z-[70]">
          <Combobox.Popup className="flex max-h-[min(20rem,var(--available-height))] w-[max(16rem,var(--anchor-width))] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-lg">
            <Combobox.Input aria-label="Search titles" placeholder="Search titles or abbreviations" className="h-11 w-full shrink-0 border-b border-border bg-background px-3 text-base outline-none focus:border-ring sm:text-sm"/>
            <Combobox.Empty className="px-3 text-sm empty:hidden">No matches. Clear search for a custom title.</Combobox.Empty>
            <Combobox.List className="min-h-0 overflow-y-auto overscroll-contain p-1">
              {(group: typeof titleGroups[number]) => <Combobox.Group key={group.label} items={group.items}>
                <Combobox.GroupLabel className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">{group.label}</Combobox.GroupLabel>
                <Combobox.Collection>
                  {(item: string) => <Combobox.Item key={item} value={item} className="flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm data-highlighted:bg-primary data-highlighted:text-primary-foreground sm:min-h-8">
                    {item}{selected === item && <span className="ml-auto">✓</span>}
                  </Combobox.Item>}
                </Combobox.Collection>
              </Combobox.Group>}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
    {custom && <input aria-label="Custom title" placeholder="Enter custom title" required pattern=".*\S.*"
      maxLength={40} value={value} onChange={event => onChange(event.target.value)}
      className="h-9 w-full rounded-md border border-input bg-background px-3 text-base text-foreground sm:text-sm"/>}
    {error && <span role="alert" className="text-destructive">{error}</span>}
  </div>
}
