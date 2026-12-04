import React, { createContext, useContext } from 'react';

const ReadingScaleContext = createContext(1);
const ReadingLineHeightContext = createContext(1);

/** Scales typography inside a reading surface (lesson body) without touching chrome. */
export function ReadingScaleProvider({
  scale,
  lineHeightScale = 1,
  children,
}: {
  scale: number;
  lineHeightScale?: number;
  children: React.ReactNode;
}) {
  return (
    <ReadingScaleContext.Provider value={scale}>
      <ReadingLineHeightContext.Provider value={lineHeightScale}>
        {children}
      </ReadingLineHeightContext.Provider>
    </ReadingScaleContext.Provider>
  );
}

export function useReadingScale(): number {
  return useContext(ReadingScaleContext);
}

export function useReadingLineHeight(): number {
  return useContext(ReadingLineHeightContext);
}
