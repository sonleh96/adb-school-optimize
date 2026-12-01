"use client";

import {
  type ReactNode,
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { ScreeningPin, useScreeningRules } from "@/lib/screening/hooks";
import { PRIMARY_RULE } from "@/lib/screening/rule-pair";
import { RuleId } from "@/lib/screening/types";
import { DEFAULT_STATE, type WorkspaceState } from "@/lib/screening/workspace/state";
import {
  type WorkspaceController,
  type WorkspaceStore,
  createWorkspaceStore,
} from "@/lib/screening/workspace/store";

/**
 * The rule a link with no rule opens: the revised paper's main rule, which the screen's words call the main rule,
 * whatever the API names as its default. Its list is asked for at the same time as the rules, so the first list does
 * not wait a round trip for them. Only an API that does not offer it makes the store follow the API's default.
 */
export const EXPECTED_DEFAULT_RULE = RuleId.parse(PRIMARY_RULE, "expected default rule");

const TEST_HOOKS = process.env.NEXT_PUBLIC_SCREENING_TEST_HOOKS === "true";

declare global {
  interface Window {
    /** Present only in builds made with NEXT_PUBLIC_SCREENING_TEST_HOOKS=true, for the browser tests. */
    __screeningWorkspace?: WorkspaceController;
  }
}

interface Context {
  store: WorkspaceStore;
  /** False until the URL has been read, so nothing is fetched for a rule the URL is about to change. */
  urlRead: boolean;
}

const WorkspaceContext = createContext<Context | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createWorkspaceStore(EXPECTED_DEFAULT_RULE));
  const [urlRead, setUrlRead] = useState(false);

  // The server renders the defaults. The URL is read before the browser paints the first frame, so a pasted link
  // never flashes the default screen, and React's hydration still sees the markup the server sent.
  useLayoutEffect(() => {
    store.attachUrl(window.location, window.history);
    setUrlRead(true);
    // Back and Forward bring back an earlier URL; the screen follows it.
    window.addEventListener("popstate", store.readUrl);
    if (TEST_HOOKS) window.__screeningWorkspace = store;
    return () => {
      window.removeEventListener("popstate", store.readUrl);
      if (TEST_HOOKS) delete window.__screeningWorkspace;
    };
  }, [store]);

  const value = useMemo(() => ({ store, urlRead }), [store, urlRead]);
  return (
    <WorkspaceContext.Provider value={value}>
      <PinnedToData>{children}</PinnedToData>
    </WorkspaceContext.Provider>
  );
}

/**
 * Every read under the workspace reads the data the state names, once the rules say the API holds it: a link to data
 * it does not hold asks for nothing, and falls back to the default when the rules arrive.
 */
function PinnedToData({ children }: { children: ReactNode }) {
  const data = useWorkspaceData();
  const versions = useScreeningRules().data?.input_versions;
  const waiting = data !== null && !versions?.some((v) => v.input_version === data);
  return (
    <ScreeningPin inputVersion={data} waiting={waiting}>
      {children}
    </ScreeningPin>
  );
}

function useContextValue(): Context {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("The screening workspace hooks must be used inside WorkspaceProvider.");
  return value;
}

export const useWorkspaceStore = (): WorkspaceStore => useContextValue().store;
export const useUrlRead = (): boolean => useContextValue().urlRead;

/** The workspace's state; the component re-renders when it changes. */
export function useWorkspaceState(): WorkspaceState {
  const store = useWorkspaceStore();
  return useSyncExternalStore(store.subscribe, store.snapshot, () => DEFAULT_STATE);
}

/** The data the state names, alone, so a component that reads only it does not re-render on every other change. */
export function useWorkspaceData(): string | null {
  const store = useWorkspaceStore();
  return useSyncExternalStore(
    store.subscribe,
    () => store.snapshot().data,
    () => null
  );
}

/** The controller the guide rail and help mode drive the workspace through. */
export const useWorkspace = (): WorkspaceController => useWorkspaceStore();
