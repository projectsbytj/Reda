/**
 * The place in the page where the CodeMirror editor lives.
 */

import { useEffect, useRef } from 'react';

interface EditorPaneProps {
  /** Creates the editor in an element and returns a function that removes it. */
  attach: (parent: HTMLElement) => () => void;
}

/** An empty element that the editor fills; React leaves its contents alone. */
export function EditorPane({ attach }: EditorPaneProps) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => (element.current ? attach(element.current) : undefined), [attach]);
  return <div ref={element} className="min-h-0 flex-1 overflow-hidden" />;
}
