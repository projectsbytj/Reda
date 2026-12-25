/**
 * Asks before a web link of the PDF is opened, and shows where it really goes: the text of a link
 * can say something else than its address.
 */

import { useEffect, useRef, type MouseEvent } from 'react';
import { Button } from './ui/button.tsx';

interface LinkDialogProps {
  /** The complete address, exactly as it will be opened. */
  address: string;
  onOpen: () => void;
  onClose: () => void;
}

/** Shows the question above the rest of the window. */
export function LinkDialog({ address, onOpen, onClose }: LinkDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const isMail = address.startsWith('mailto:');

  const open = (event: MouseEvent) => {
    // The second half of a double-click on the link is not an answer.
    if (event.detail > 1) return;
    dialog.current?.close();
    onOpen();
  };

  return (
    <dialog
      ref={dialog}
      aria-label={isMail ? 'Write a mail' : 'Open a web page'}
      onClose={onClose}
      className="m-auto w-[min(32rem,92vw)] rounded-md border bg-background p-4 text-foreground backdrop:bg-black/40"
    >
      <h2 className="font-semibold">
        {isMail ? 'Open your mail program?' : 'Open this page in your browser?'}
      </h2>
      <p className="my-3 max-h-48 overflow-y-auto border bg-muted p-2 break-all select-text">
        {address}
      </p>
      {!isMail && (
        <p className="mb-3 text-muted-foreground">
          The website is <strong className="break-all">{new URL(address).host}</strong>.
        </p>
      )}
      <div className="flex justify-end gap-2">
        {/* First, so that it has the focus: a key that is held down must not open anything. */}
        <Button variant="outline" onClick={() => dialog.current?.close()}>
          Cancel
        </Button>
        <Button onClick={open}>Open</Button>
      </div>
    </dialog>
  );
}
