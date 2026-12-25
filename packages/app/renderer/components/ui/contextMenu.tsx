/**
 * A small menu at any place of the window, for a right-click or the menu key. The browser itself
 * closes it with Escape or a click elsewhere.
 */

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { MENU_ITEM, type MenuItem } from './menuButton.tsx';

interface ContextMenuProps {
  /** What the menu is for, for screen readers. */
  label: string;
  /** Where its top left corner goes, if there is room. */
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}

/** Shows the menu as long as it is on the page. */
export function ContextMenu({ label, x, y, items, onClose }: ContextMenuProps) {
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    if (!element.matches(':popover-open')) element.showPopover();
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width - 4))}px`;
    element.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height - 4))}px`;
  }, [x, y]);
  // The keys go on from here, and Escape gives the focus back.
  useEffect(() => menu.current?.querySelector('button')?.focus(), [x, y]);

  const move = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const buttons = [...(menu.current?.querySelectorAll('button') ?? [])];
    const now = buttons.findIndex((button) => button === document.activeElement);
    buttons[(now + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div
      ref={menu}
      role="menu"
      popover="auto"
      aria-label={label}
      onKeyDown={move}
      // On Windows, letting go of the menu key asks for a menu again, now inside this one.
      onContextMenu={(event) => event.preventDefault()}
      onToggle={(event) => {
        if (event.newState === 'closed') onClose();
      }}
      className="inset-auto m-0 w-44 rounded-md border bg-background p-1 text-foreground shadow-lg"
    >
      {items.map(({ label: name, icon, onSelect }) => (
        <button
          key={name}
          type="button"
          role="menuitem"
          className={MENU_ITEM}
          onClick={() => {
            menu.current?.hidePopover();
            onSelect();
          }}
        >
          {icon} {name}
        </button>
      ))}
    </div>
  );
}
