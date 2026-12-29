import { Toast } from '@/components/toast';
import { store, useStore } from '@/mock/store';

const dismiss = () => store.clearNotice();

/** The one confirmation bar of the app ("Įrašyta" + "Atšaukti"), driven by the shared sketch store. */
export function StoreToast({ bottom }: { bottom: number }) {
  const notice = useStore((s) => s.notice);
  return <Toast message={notice} onDismiss={dismiss} bottom={bottom} />;
}
