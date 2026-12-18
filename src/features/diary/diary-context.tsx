import { createContext, useContext, type ReactNode } from 'react';

import type { DiaryApi } from '@/data/diary';

const DiaryContext = createContext<DiaryApi | null>(null);

/** The real diary. Null in the sketch build, where Diena and Įrašyti show fictional data. */
export const useDiaryApi = () => useContext(DiaryContext);

export function DiaryProvider({ api, children }: { api: DiaryApi | null; children: ReactNode }) {
  return <DiaryContext.Provider value={api}>{children}</DiaryContext.Provider>;
}
