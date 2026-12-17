import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// Read tab drafts before accepting input so hydration cannot replace new typing.
export function useDraftHydration() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
