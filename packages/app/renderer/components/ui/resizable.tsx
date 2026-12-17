/**
 * Panels with a border that can be dragged. From shadcn/ui (MIT, see
 * THIRD_PARTY_NOTICES.md), shortened.
 */

import { cn } from 'cn';
import {
  Group,
  Panel,
  Separator,
  type GroupProps,
  type SeparatorProps,
} from 'react-resizable-panels';

/** Holds panels next to each other, or on top of each other. */
export function ResizablePanelGroup({ className, ...props }: GroupProps) {
  return <Group className={cn('flex h-full w-full', className)} {...props} />;
}

export { Panel as ResizablePanel };

/** The border between two panels. Its clickable area is wider than the visible line. */
export function ResizableHandle({ className, ...props }: SeparatorProps) {
  return (
    <Separator
      className={cn(
        'relative shrink-0 bg-border outline-none after:absolute hover:bg-ring focus-visible:bg-ring',
        'aria-[orientation=vertical]:w-px aria-[orientation=vertical]:after:inset-y-0 aria-[orientation=vertical]:after:-inset-x-1',
        'aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:-inset-y-1',
        className,
      )}
      {...props}
    />
  );
}
