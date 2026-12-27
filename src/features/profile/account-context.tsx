import { createContext, useContext, type ReactNode } from 'react';

import type { UsageApi } from '@/data/ai-usage';
import type { ExportApi } from '@/data/export';
import type { GoalsApi } from '@/data/goals';
import type { HealthKeysApi } from '@/data/health-keys';
import type { MeasurementsApi } from '@/data/measurements';
import type { TargetsApi } from '@/data/targets';

export type AccountApis = { targets: TargetsApi; usage: UsageApi; export: ExportApi; goals: GoalsApi; measurements: MeasurementsApi; healthKeys: HealthKeysApi };
const AccountContext = createContext<AccountApis | null>(null);

/** Targets, the goal calculator, water and weight records, the Apple Health import key, the AI usage counter and the "all my data" file. Null in the sketch build. */
export const useAccountApis = () => useContext(AccountContext);

export function AccountProvider({ apis, children }: { apis: AccountApis | null; children: ReactNode }) {
  return <AccountContext.Provider value={apis}>{children}</AccountContext.Provider>;
}
