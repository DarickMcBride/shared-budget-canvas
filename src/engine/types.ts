export type PersonLayout = 'detailed' | 'allowance' | 'compact';
export type AccountType = 'Mortgage' | 'Tax' | 'Savings';
export type LinkedTarget = 'mortgage' | 'taxes' | 'utilities' | 'insurance' | 'monthlySubscriptions' | 'yearlySubscriptions' | 'yearlyBills' | 'homeInsuranceHalf' | 'shared' | null;

export interface SharedBills {
  firstLoan: number;
  secondLoan: number;
  extraMortgage: number;
  p3MortgageBase: number;
  propertyTaxesMonthly: number;
  homeInsuranceAnnual: number;
  trashWater: number;
  smud: number;
  pge: number;
  p3Smud: number;
  p3Pge: number;
}

export interface IncomeItem {
  id: string;
  row: number;
  name: string;
  amount: number;
  amountReadOnly?: boolean;
}

export interface SubItem {
  account?: AccountType;
  chargeDate?: string;
  excludedFromTransfers?: boolean;
  id: string;
  row: number;
  name: string;
  amount: number;
  amountReadOnly?: boolean;
}

export interface ExpenseItem {
  chargeDate?: string;
  id: string;
  row: number;
  name: string;
  amount: number;
  formula: string | null;
  weeklyAmount: number | null;
  amountReadOnly?: boolean;
  category: string | null;
  account: AccountType | null;
  linked: boolean;
  linkedTarget: LinkedTarget;
}

export interface PersonBudget {
  index: number;
  name: string;
  layout: PersonLayout;
  incomeItems: IncomeItem[];
  monthlySpendingAllowance: number | null;
  monthlySubscriptions: SubItem[];
  openSlots?: Partial<Record<SubSectionType | 'expenses' | 'categories', number>>;
  yearlySubscriptions: SubItem[];
  yearlyBills: SubItem[];
  insuranceItems: SubItem[];
  expenses: ExpenseItem[];
  categories: string[];
}

export interface BudgetDocument {
  monthlyFirst: boolean;
  title: string;
  updatedAt: string;
  revision?: string;
  sharedBills: SharedBills;
  people: PersonBudget[];
}

export interface CategoryBreakdown {
  category: string;
  amount: number;
  percentOfExpenses: number;
}

export interface ComputedExpense extends ExpenseItem {
  computedAmount: number;
  percentOfIncome: number;
  payeeName: string | null;
}

export type ExpenseSource = 'monthly' | SubSectionType;

export interface MonthlyExpenseEntry {
  id: string;
  name: string;
  computedAmount: number;
  percentOfIncome: number;
  category: string | null;
  account: AccountType | null;
  chargeDate?: string;
  payeeName: string | null;
  weeklyAmount: number | null;
  annualAmount: number | null;
  linked: boolean;
  linkedTarget: LinkedTarget;
  source: ExpenseSource;
  excludedFromTransfers?: boolean;
  rawExpense?: ExpenseItem;
  rawSubItem?: SubItem;
}

export interface ComputedPersonBudget {
  index: number;
  name: string;
  layout: PersonLayout;
  totalIncome: number;
  totalExpenses: number;
  expenseRatio: number;
  leftOver: number;
  weeklyMoney: number;
  biweeklyMoney: number;
  monthlySpendingAllowance: number | null;
  leftOverAfterAllowance: number | null;
  weeklyAfterAllowance: number | null;
  biweeklyAfterAllowance: number | null;
  addToMortgageAccount: number | null;
  addToTaxAccount: number | null;
  addToSavingsAccount: number | null;
  totalTransfers: number | null;
  monthlySubsTotal: number;
  totalInsurance: number;
  yearlySubsTotal: number;
  yearlySubsMonthly: number;
  yearlyBillsTotal: number;
  yearlyBillsMonthly: number;
  owedByTarget: Record<string, number>;
  expenses: ComputedExpense[];
  monthlyExpenses: MonthlyExpenseEntry[];
  categoryBreakdown: CategoryBreakdown[];
}

export interface PersonSharedShare {
  personIndex: number;
  name: string;
  mortgage: number;
  taxes: number;
  utilities: number;
  owesP1: number;
  baseBillsTotal: number;
  total: number;
}

export interface NetTransfer {
  fromIndex: number;
  fromName: string;
  toIndex: number;
  toName: string;
  amount: number;
}

export interface ComputedBudget {
  shared: {
    totalMortgage: number;
    propertyTaxesAnnual: number;
    propertyTaxesMonthly: number;
    homeInsuranceAnnual: number;
    homeInsuranceMonthly: number;
    totalTaxesInsuranceAnnual: number;
    totalTaxesInsuranceMonthly: number;
    sharedUtilitiesTotal: number;
    p3TrashWater: number;
    p3UtilitiesTotal: number;
    totalMonthlySharedBills: number;
    shares: PersonSharedShare[];
    totalSharesMortgage: number;
    totalSharesTaxes: number;
    totalSharesUtilities: number;
    totalSharesAll: number;
    unallocatedBills: number;
    shareAdjustments: number;
  };
  settlements: {
    netP2ToP1: number;
    netP2ToP3: number;
    netP3ToP1: number;
    positions: { personIndex: number; name: string; netPosition: number }[];
    totalNetCheck: number;
    transfers: NetTransfer[];
  };
  combined: {
    beforeAllowance: number;
    leftOver: number;
    weekly: number;
    biweekly: number;
    afterAllowance: number;
    annualMonthlyReserve: number;
  };
  people: ComputedPersonBudget[];
}

export type SharedBillField =
  | 'firstLoan'
  | 'secondLoan'
  | 'extraMortgage'
  | 'propertyTaxesMonthly'
  | 'homeInsuranceAnnual'
  | 'trashWater'
  | 'smud'
  | 'pge'
  | 'p3Smud'
  | 'p3Pge';

export type SubSectionType = 'monthlySubscriptions' | 'yearlySubscriptions' | 'yearlyBills' | 'insurance';

export type MutationOp =
  | { type: 'updateSharedBill'; field: SharedBillField; value: number }
  | { type: 'updateIncome'; personIndex: number; row: number; name?: string; amount?: number }
  | { type: 'updateAllowance'; personIndex: number; amount: number }
  | {
      type: 'updateExpense';
      personIndex: number;
      row: number;
      name?: string;
      amount?: number;
      weeklyAmount?: number | null;
      category?: string | null;
      account?: AccountType | null;
    }
  | {
      type: 'addExpense';
      personIndex: number;
      name: string;
      amount: number;
      weeklyAmount: number | null;
      category: string | null;
      account: AccountType | null;
    }
  | { type: 'deleteExpense'; personIndex: number; row: number }
  | { type: 'updateSubItem'; personIndex: number; section: SubSectionType; row: number; account?: AccountType; name?: string; amount?: number }
  | { type: 'addSubItem'; personIndex: number; section: SubSectionType; account?: AccountType; name: string; amount: number }
  | { type: 'deleteSubItem'; personIndex: number; section: SubSectionType; row: number };

export type ThemeMode = 'dark' | 'light' | 'system';
export type TabId = 'household' | '0' | '1' | '2';
