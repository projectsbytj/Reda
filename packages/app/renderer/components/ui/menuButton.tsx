/**
 * A button that opens a small menu below it. The browser itself opens and closes the menu,
 * also with Escape or a click elsewhere.
 */

import { useId, useRef, type ReactNode } from 'react';
import { cn } from 'cn';
import { Button } from './button.tsx';

/** The look of one line of a menu. */
export const MENU_ITEM =
  'flex w-full items-center gap-2 rounded-xs px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0';

/** One line of a menu. */
export interface MenuItem {
  label: string;
  icon: ReactNode;
  /** Smaller text below the label. */
  hint?: string;
  disabled?: boolean;
  onSelect: () => void;
}

interface MenuButtonProps {
  /** What the button does, for its tooltip and for screen readers. */
  title: string;
  /** What the button shows. */
  children: ReactNode;
  items: MenuItem[];
  className?: string;
  size?: 'sm' | 'icon';
  variant?: 'outline' | 'ghost';
  disabled?: boolean;
  /** Which edge of the button the menu follows. */
  align?: 'left' | 'right';
  /** Called before the menu is shown, for example to load its contents. */
  onOpen?: () => void;
}

/** Draws the button and its menu. */
export function MenuButton({
  title,
  children,
  items,
  className,
  size = 'sm',
  variant = 'ghost',
  disabled,
  align = 'left',
  onOpen,
}: MenuButtonProps) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  // Links the menu to its own button, when there are several menus on the page.
  const anchor = `--menu${id.replace(/[^a-zA-Z0-9]/g, '-')}`;

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        style={{ anchorName: anchor }}
        title={title}
        aria-label={title}
        disabled={disabled}
        popoverTarget={id}
      >
        {children}
      </Button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        aria-label={title}
        onToggle={(event) => {
          if (event.newState === 'open') onOpen?.();
        }}
        style={{
          positionAnchor: anchor,
          top: 'anchor(bottom)',
          ...(align === 'left' ? { left: 'anchor(left)' } : { right: 'anchor(right)' }),
        }}
        className={cn(
          'inset-auto m-0 mt-1 max-h-[70vh] w-72 overflow-y-auto rounded-md border bg-background p-1 text-foreground shadow-lg',
        )}
      >
        {items.map(({ label, icon, hint, disabled: isOff, onSelect }) => (
          <button
            key={label}
            type="button"
            className={MENU_ITEM}
            disabled={isOff}
            onClick={() => {
              menu.current?.hidePopover();
              onSelect();
            }}
          >
            {icon}
            <span className="min-w-0">
              <span className="block truncate">{label}</span>
              {hint && <span className="block truncate text-xs text-muted-foreground">{hint}</span>}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
