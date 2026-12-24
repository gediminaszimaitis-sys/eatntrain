import { createContext, useContext, type ReactNode } from 'react';

import type { UsageApi } from '@/data/ai-usage';
import type { ExportApi } from '@/data/export';
import type { GoalsApi } from '@/data/goals';
import type { TargetsApi } from '@/data/targets';

export type AccountApis = { targets: TargetsApi; usage: UsageApi; export: ExportApi; goals: GoalsApi };
const AccountContext = createContext<AccountApis | null>(null);

/** Targets, the goal calculator, the AI usage counter and the "all my data" file. Null in the sketch build. */
export const useAccountApis = () => useContext(AccountContext);

export function AccountProvider({ apis, children }: { apis: AccountApis | null; children: ReactNode }) {
  return <AccountContext.Provider value={apis}>{children}</AccountContext.Provider>;
}
