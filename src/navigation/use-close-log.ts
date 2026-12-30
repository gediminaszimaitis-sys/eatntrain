import { useRouter } from 'expo-router';

/** Closing the log screen goes back in the tab history (the tab it was opened from); with no history (direct link) it goes to Diena. */
export function useCloseLog() {
  const router = useRouter();
  return () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
}
