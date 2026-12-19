import { createContext, useContext, type ReactNode } from 'react';

import type { PhotoApi } from '@/data/photo';

const PhotoContext = createContext<PhotoApi | null>(null);

/** The photo recognition. Null in the sketch build, where there is no function to call. */
export const usePhotoApi = () => useContext(PhotoContext);

export function PhotoProvider({ api, children }: { api: PhotoApi | null; children: ReactNode }) {
  return <PhotoContext.Provider value={api}>{children}</PhotoContext.Provider>;
}
