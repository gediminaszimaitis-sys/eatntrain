// The water portion one tap adds (150 / 250 / 330 / 500 ml). Kept on this device only (nothing is sent to the database); 250 ml until chosen.
import { DEFAULT_WATER_PORTION, isWaterPortion } from '@/domain/measurements';

const KEY = 'eat.water-portion.v1';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage can be blocked (private mode)
  }
};

export function getWaterPortion(): number {
  try {
    const v = Number(store()?.getItem(KEY));
    return isWaterPortion(v) ? v : DEFAULT_WATER_PORTION;
  } catch {
    return DEFAULT_WATER_PORTION;
  }
}

export function setWaterPortion(ml: number): void {
  try {
    if (isWaterPortion(ml)) store()?.setItem(KEY, String(ml));
  } catch {
    // without storage the choice is simply forgotten
  }
}
