/**
 * What the history page knows and does: the versions and branches, the selected version and
 * what has changed since then, saving a version, bringing one back and going to another branch.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FileChange, MergeChoice, MergePlan, Version } from '@reda/core/browser';
import type { PassagePlace, ProjectChange, ShownVersions } from '../../shared/api.ts';

interface HistoryOptions {
  /** Shows the files after some of them were replaced. */
  onRestored: (change: ProjectChange) => Promise<void>;
  onError: (error: unknown) => void;
}

/** Versions that "Show older versions" adds. */
const MORE = 200;

/** Loads the history. Use it only while the page is visible. */
export function useHistory({ onRestored, onError }: HistoryOptions) {
  const [list, setList] = useState<ShownVersions | null>(null);
  const [selected, setSelected] = useState<Version | null>(null);
  /** The comparison on screen, with the version it belongs to. */
  const [comparison, setComparison] = useState<{ id: string; changes: FileChange[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** A merge that waits for the user's answers. */
  const [merge, setMerge] = useState<MergePlan | null>(null);
  const selectedRef = useRef<Version | null>(null);
  /** How many versions to list; more after the user asked for older ones. */
  const limitRef = useRef<number | undefined>(undefined);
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

  /** Reads the versions again and compares once more, maybe with where the user is now. */
  const refresh = useCallback(
    async (selectCurrent = false) => {
      const list = await window.reda.listVersions(limitRef.current);
      setList(list);
      const version =
        (selectCurrent ? null : selectedRef.current) ??
        list.versions.find(({ id }) => id === list.current?.newest);
      if (version) await compare(version);
      return list;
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
      setMerge(null);
      compare(version).catch(onError);
    },
    [compare, onError],
  );

  const loadOlder = useCallback(
    (shown: number) =>
      run(async () => {
        limitRef.current = shown + MORE;
        await refresh();
      }),
    [refresh, run],
  );

  const save = useCallback(
    (name: string) =>
      run(async () => {
        // The merge was planned for the version before this one.
        setMerge(null);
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

  /** Runs a request that goes to another place in the tree, and shows where the user is then. */
  const go = useCallback(
    (request: () => Promise<ProjectChange>) =>
      run(async () => {
        await onRestored(await request());
        const { current } = await refresh(true);
        if (current) {
          setMessage(
            `You are on the branch ${current.name} now. All other versions are still here.`,
          );
        }
      }),
    [onRestored, refresh, run],
  );

  /** Merges with the answers of the user, and shows the joined version. */
  const finishMerge = useCallback(
    (plan: MergePlan, choices: MergeChoice[]) =>
      run(async () => {
        // Also after an error, because the plan does not fit anymore then.
        setMerge(null);
        const change = await window.reda.mergeBranch(plan, choices);
        await onRestored(change);
        await refresh(true);
        const count = change.changed.length;
        setMessage(
          `${plan.from.name} is merged into ${plan.into.name}. ` +
            (count === 0
              ? 'No file had to change.'
              : `${count === 1 ? 'One file has' : `${count} files have`} changed.`),
        );
      }),
    [onRestored, refresh, run],
  );

  /** Merges a branch into the current one, or asks first where both have changed the same. */
  const startMerge = useCallback(
    async (branch: string) => {
      let plan: MergePlan | undefined;
      await run(async () => {
        plan = await window.reda.prepareMerge(branch);
        await refresh();
      });
      if (!plan) return;
      if (plan.questions.length > 0) setMerge(plan);
      else await finishMerge(plan, []);
    },
    [finishMerge, refresh, run],
  );

  const renameBranch = useCallback(
    (branch: string, name: string) =>
      run(async () => {
        await window.reda.renameBranch(branch, name);
        await refresh();
      }),
    [refresh, run],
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
    restoreVersion: (id: string) => go(() => window.reda.restoreVersion(id)),
    switchBranch: (branch: string) => go(() => window.reda.switchBranch(branch)),
    /** Without an id, the branch starts at the current text. */
    startBranch: (name: string, id?: string) => go(() => window.reda.startBranch(name, id)),
    renameBranch,
    merge,
    startMerge,
    finishMerge,
    cancelMerge: () => setMerge(null),
    restoreFile: (id: string, file: string) => restore(() => window.reda.restoreVersion(id, file)),
    restorePassage: (file: string, { from, to, oldText, newText }: PassagePlace) =>
      restore(() => window.reda.restorePassage(file, { from, to, oldText, newText })),
  };
}
