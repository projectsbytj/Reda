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

/** The gap between two panels, which can be dragged. It lights up under the mouse. */
export function ResizableHandle({ className, ...props }: SeparatorProps) {
  return (
    <Separator
      className={cn(
        'shrink-0 bg-clip-content outline-none transition-colors hover:bg-ring focus-visible:bg-ring',
        'aria-[orientation=vertical]:w-2 aria-[orientation=vertical]:px-[3px]',
        'aria-[orientation=horizontal]:h-2 aria-[orientation=horizontal]:py-[3px]',
        className,
      )}
      {...props}
    />
  );
}
