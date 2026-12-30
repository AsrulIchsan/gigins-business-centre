/**
 * lib/operating-expense.ts
 * Pure helper functions for real Operating Expense calculation (DAILY & MONTHLY pro-rata)
 * using calendar-safe YYYY-MM-DD UTC math (no timezone shift issues).
 */

export type ExpensePeriodType = "DAILY" | "MONTHLY";

export type ExpenseCategory =
  | "GAJI"
  | "UTILITAS"
  | "PENYUSUTAN"
  | "SEWA"
  | "LAINNYA";

export interface OperatingExpenseRecord {
  id: string;
  businessId: string;
  periodType: ExpensePeriodType;
  category: ExpenseCategory;
  title: string;
  amount: number;
  expenseDate: string; // YYYY-MM-DD
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AllocatedExpense {
  expense: OperatingExpenseRecord;
  allocatedAmount: number;
  overlapDays: number;
  totalDaysInMonth: number;
  isProrated: boolean;
}

export const EXPENSE_CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; shortLabel: string; coaCode: string }
> = {
  GAJI: {
    label: "Gaji Karyawan, Apoteker & Kasir",
    shortLabel: "Gaji Staf",
    coaCode: "61104",
  },
  UTILITAS: {
    label: "Beban Listrik, Air, Internet & POS Software",
    shortLabel: "Utilitas & POS",
    coaCode: "61103",
  },
  SEWA: {
    label: "Beban Sewa Tempat / Bangunan",
    shortLabel: "Sewa Tempat",
    coaCode: "61106",
  },
  PENYUSUTAN: {
    label: "Beban Penyusutan & Pemeliharaan Fasilitas",
    shortLabel: "Penyusutan/Rawat",
    coaCode: "61105",
  },
  LAINNYA: {
    label: "Beban Operasional Lainnya",
    shortLabel: "Lainnya",
    coaCode: "61107",
  },
};

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "GAJI",
  "UTILITAS",
  "SEWA",
  "PENYUSUTAN",
  "LAINNYA",
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Formats a Date into local calendar YYYY-MM-DD.
 */
export function toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Parses YYYY-MM-DD into UTC midnight epoch ms.
 */
function parseDateKeyUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/**
 * Returns total calendar days in a given year (full) and 1-indexed month (1..12).
 */
export function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

/**
 * Allocates operating expenses across an inclusive local date range [startDate, endDate].
 * - DAILY expenses: 100% if expenseDate is inside [start, end], else omitted.
 * - MONTHLY expenses: exact pro-rata overlapDays / daysInMonth of that expense's month.
 */
export function allocateExpensesForRange(
  expenses: OperatingExpenseRecord[],
  rangeStart: Date,
  rangeEnd: Date
): {
  totalAllocated: number;
  dailyTotal: number;
  monthlyAllocatedTotal: number;
  byCategory: Record<ExpenseCategory, number>;
  items: AllocatedExpense[];
} {
  const startStr = toLocalDateString(rangeStart);
  const endStr = toLocalDateString(rangeEnd);
  const startMs = parseDateKeyUtcMs(startStr);
  const endMs = parseDateKeyUtcMs(endStr);

  const byCategory: Record<ExpenseCategory, number> = {
    GAJI: 0,
    UTILITAS: 0,
    SEWA: 0,
    PENYUSUTAN: 0,
    LAINNYA: 0,
  };

  let dailyTotal = 0;
  let monthlyAllocatedTotal = 0;
  const items: AllocatedExpense[] = [];

  for (const exp of expenses) {
    const amount = Number(exp.amount) || 0;
    if (amount <= 0) continue;

    if (exp.periodType === "DAILY") {
      const expMs = parseDateKeyUtcMs(exp.expenseDate);
      if (expMs >= startMs && expMs <= endMs) {
        dailyTotal += amount;
        byCategory[exp.category] = (byCategory[exp.category] || 0) + amount;
        items.push({
          expense: exp,
          allocatedAmount: amount,
          overlapDays: 1,
          totalDaysInMonth: 1,
          isProrated: false,
        });
      }
    } else {
      const [yStr, mStr] = exp.expenseDate.slice(0, 10).split("-");
      const year = Number(yStr);
      const month = Number(mStr);
      if (!year || !month) continue;
      const daysInMonth = getDaysInMonth(year, month);
      const monthStartMs = Date.UTC(year, month - 1, 1);
      const monthEndMs = Date.UTC(year, month - 1, daysInMonth);

      const overlapStart = Math.max(startMs, monthStartMs);
      const overlapEnd = Math.min(endMs, monthEndMs);
      if (overlapEnd < overlapStart) continue;

      const overlapDays = Math.round((overlapEnd - overlapStart) / MS_PER_DAY) + 1;
      const allocated = (amount * overlapDays) / daysInMonth;
      monthlyAllocatedTotal += allocated;
      byCategory[exp.category] = (byCategory[exp.category] || 0) + allocated;
      items.push({
        expense: exp,
        allocatedAmount: allocated,
        overlapDays,
        totalDaysInMonth: daysInMonth,
        isProrated: overlapDays < daysInMonth,
      });
    }
  }

  return {
    totalAllocated: dailyTotal + monthlyAllocatedTotal,
    dailyTotal,
    monthlyAllocatedTotal,
    byCategory,
    items,
  };
}
