import React, { createContext, useContext } from 'react';

const ReadingScaleContext = createContext(1);

/** Scales typography inside a reading surface (lesson body) without touching chrome. */
export function ReadingScaleProvider({
  scale,
  children,
}: {
  scale: number;
  children: React.ReactNode;
}) {
  return <ReadingScaleContext.Provider value={scale}>{children}</ReadingScaleContext.Provider>;
}

export function useReadingScale(): number {
  return useContext(ReadingScaleContext);
}
