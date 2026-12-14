// lib/salary.ts — shared by the salary API and the Expenses & staff page.

export const SALARY_NATURE = "Salary / wages";

/** Expense name used when a month's salary is paid; also how the statement finds it again. */
export function salaryLabel(name: string, month: string) {
  const [y, m] = month.split("-").map(Number);
  const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  return `Salary: ${name} (${label})`;
}
