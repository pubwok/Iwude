'use client'

import { Menu } from '@base-ui/react/menu'
import { cn } from '@/lib/utils'

export const DropdownMenu = Menu.Root
export const DropdownMenuTrigger = Menu.Trigger
export const DropdownMenuGroup = Menu.Group
export const DropdownMenuLabel = Menu.GroupLabel

export function DropdownMenuContent({ className, ...props }: Menu.Popup.Props) {
  return <Menu.Portal>
    <Menu.Positioner align="end" sideOffset={5} collisionPadding={8} className="z-50">
      <Menu.Popup className={cn('min-w-44 max-w-[calc(100vw-1rem)] max-h-[var(--available-height)] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none', className)} {...props}/>
    </Menu.Positioner>
  </Menu.Portal>
}

const menuItem = 'flex min-h-8 cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-xs outline-none data-highlighted:bg-muted data-disabled:opacity-45 [&>svg]:size-4 [&>svg]:shrink-0'

export function DropdownMenuItem({ className, ...props }: Menu.Item.Props) {
  return <Menu.Item className={cn(menuItem, className)} {...props}/>
}

export function DropdownMenuLinkItem({ className, ...props }: Menu.LinkItem.Props) {
  return <Menu.LinkItem closeOnClick className={cn(menuItem, className)} {...props}/>
}

export function DropdownMenuSeparator() {
  return <Menu.Separator className="my-1 border-t border-border"/>
}
