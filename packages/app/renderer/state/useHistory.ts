/**
 * What the history page knows and does: the list of versions, the selected one and what has
 * changed since then, saving a version and bringing one back.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FileChange, Version } from '@reda/core/browser';
import type { PassagePlace, ProjectChange, ShownVersions } from '../../shared/api.ts';

interface HistoryOptions {
  /** Shows the files after some of them were replaced. */
  onRestored: (change: ProjectChange) => Promise<void>;
  onError: (error: unknown) => void;
}

/** Loads the history. Use it only while the page is visible. */
export function useHistory({ onRestored, onError }: HistoryOptions) {
  const [list, setList] = useState<ShownVersions | null>(null);
  const [selected, setSelected] = useState<Version | null>(null);
  /** The comparison on screen, with the version it belongs to. */
  const [comparison, setComparison] = useState<{ id: string; changes: FileChange[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const selectedRef = useRef<Version | null>(null);
  /** Counts the requests, so that a slow answer cannot replace a newer one. */
  const requestRef = useRef(0);

  /** Selects a version and compares it with the current files. */
  const compare = useCallback(async (version: Version) => {
    const request = ++requestRef.current;
    selectedRef.current = version;
    setSelected(version);
    const changes = await window.reda.compareVersion(version.id);
    if (request === requestRef.current) setComparison({ id: version.id, changes });
  }, []);

  /** Reads the newest versions again and compares once more. */
  const refresh = useCallback(
    async (selectNewest = false) => {
      const newest = await window.reda.listVersions();
      setList((current) => {
        // Keeps the older versions that were loaded by hand.
        const last = newest.versions.at(-1);
        const index = current?.versions.findIndex(({ id }) => id === last?.id) ?? -1;
        if (!current || index === -1) return newest;
        return {
          ...newest,
          versions: [...newest.versions, ...current.versions.slice(index + 1)],
          hasOlder: current.hasOlder,
        };
      });
      const version = (selectNewest ? null : selectedRef.current) ?? newest.versions[0];
      if (version) await compare(version);
    },
    [compare],
  );

  // Load at the start, and again when files change, for example by an AI assistant.
  useEffect(() => {
    const reload = async () => {
      try {
        await refresh();
      } catch (error) {
        onError(error);
      }
    };
    void reload();
    return window.reda.onProjectChange(() => void reload());
  }, [onError, refresh]);

  /** Runs one action at a time and reports its problems. Returns true if it worked. */
  const run = useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      setBusy(true);
      setMessage(null);
      try {
        await action();
        return true;
      } catch (error) {
        onError(error);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [onError],
  );

  const select = useCallback(
    (version: Version) => {
      setMessage(null);
      compare(version).catch(onError);
    },
    [compare, onError],
  );

  const loadOlder = useCallback(
    (last: Version) =>
      run(async () => {
        const older = await window.reda.listVersions(last.id);
        setList(
          (current) => current && { ...older, versions: [...current.versions, ...older.versions] },
        );
      }),
    [run],
  );

  const save = useCallback(
    (name: string) =>
      run(async () => {
        await window.reda.saveVersion(name);
        await refresh(true);
        setMessage('The version is saved.');
      }),
    [refresh, run],
  );

  /** Runs a request that replaces files, and shows the result. */
  const restore = useCallback(
    (request: () => Promise<ProjectChange>) =>
      run(async () => {
        await onRestored(await request());
        await refresh();
        setMessage('Done. The text from before is in the list too, so you can go back to it.');
      }),
    [onRestored, refresh, run],
  );

  return {
    list,
    selected,
    /** Null while the comparison is being made. */
    changes: comparison && comparison.id === selected?.id ? comparison.changes : null,
    busy,
    message,
    select,
    loadOlder,
    save,
    restoreVersion: (id: string, file?: string) =>
      restore(() => window.reda.restoreVersion(id, file)),
    restorePassage: (file: string, { from, to, oldText, newText }: PassagePlace) =>
      restore(() => window.reda.restorePassage(file, { from, to, oldText, newText })),
  };
}
