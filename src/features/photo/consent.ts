// The person's agreement that the photo goes to Anthropic. Kept on this device only; asked once.
const KEY = 'eat.photo-consent.v1';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage can be blocked (private mode)
  }
};

export function hasConsent(): boolean {
  try {
    return store()?.getItem(KEY) === 'yes';
  } catch {
    return false;
  }
}

export function giveConsent(): void {
  try {
    store()?.setItem(KEY, 'yes');
  } catch {
    // without storage the question is simply asked again next time
  }
}
