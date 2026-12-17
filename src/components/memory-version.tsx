"use client";

import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from "react";

const MemoryVersion = createContext<{
  draftVersion: number;
  versionRef: RefObject<number>;
  acknowledge: (version: number) => void;
} | null>(null);

export function MemoryVersionProvider({
  initialVersion,
  children,
}: {
  initialVersion: number;
  children: ReactNode;
}) {
  const [draftVersion, setDraftVersion] = useState(initialVersion);
  const versionRef = useRef(initialVersion);
  function acknowledge(version: number) {
    // An append can succeed after someone else's edit. Never rebase an open draft over it.
    if (version !== versionRef.current + 1) return;
    versionRef.current = version;
    setDraftVersion(version);
  }
  return (
    <MemoryVersion.Provider value={{ draftVersion, versionRef, acknowledge }}>
      {children}
    </MemoryVersion.Provider>
  );
}

export function useMemoryVersion() {
  const value = useContext(MemoryVersion);
  if (!value) throw new Error("Memory editing requires a MemoryVersionProvider");
  return value;
}
