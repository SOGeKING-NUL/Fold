const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

async function apiFetch<T>(path: string, init?: RequestInit & { token?: string }): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.token) {
    headers.set("Authorization", `Bearer ${init.token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });
  if (res.status === 401) {
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
    throw new Error("Unauthorized");
  }
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json();
}

/** FastAPI sends { detail: string } for errors we raise and { detail: [{ msg }] } for validation. */
async function errorMessage(res: Response): Promise<string> {
  const body = await res.text();
  try {
    const { detail } = JSON.parse(body);
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg;
  } catch {
    // not JSON, fall through
  }
  return `Request failed (${res.status})`;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export interface DashboardSummary {
  income_minor: number;
  expense_minor: number;
  investment_minor: number;
  net_cashflow_minor: number;
}

export interface BreakdownRow {
  key: string;
  amount_minor: number;
}

export interface CategoryRow extends BreakdownRow {
  /** Same category over the previous window of equal length. */
  previous_minor: number;
}

/** The ten labels the classifier can return. */
export const CATEGORIES = [
  "food", "travel", "shopping", "entertainment", "healthcare",
  "education", "utilities", "emi", "investment", "friends",
] as const;

export type BudgetStatus = "ok" | "near" | "over";

export interface Budget {
  category: string;
  limit_minor: number;
  /** Spent this calendar month, IST. */
  spent_minor: number;
  /** near from 80% of the limit, over above 100%. */
  status: BudgetStatus;
}

export interface Account {
  id: number;
  name: string;
  account_type: string;
  balance: number;
  institution_name?: string;
  account_number_last4?: string;
  is_default?: boolean;
}

export interface Transaction {
  id: number;
  type: "income" | "expense" | "transfer" | "opening_balance";
  source: string;
  description: string;
  occurred_at: string;
  /** Paise. */
  amount: number;
  category: string;
  account_id: number | null;
  account_name: string | null;
  to_account_name: string | null;
  payment_provider: string | null;
  /** False for imported statement rows: they never moved a balance. */
  affects_balance: boolean;
}

export interface DailyTrendPoint {
  day: string;
  expense_minor: number;
  income_minor: number;
}

export type Period = "weekly" | "monthly" | "quarterly";

export interface DashboardData {
  period: Period;
  period_label: string;
  window_days: number;
  summary: DashboardSummary;
  /** Previous window of equal length (month to date compares to the same days last month). */
  previous_summary: DashboardSummary;
  by_category: CategoryRow[];
  by_payment_method: BreakdownRow[];
  by_account: BreakdownRow[];
  accounts: Account[];
  /** One point per IST day in the window, zero-filled, oldest first. */
  daily_trend: DailyTrendPoint[];
  /** The previous window's points. For monthly this is the whole of last month. */
  previous_daily_trend: DailyTrendPoint[];
  /** Five largest expenses in the window. */
  top_expenses: Transaction[];
  budgets: Budget[];
  recent_transactions: Transaction[];
}

export interface TransactionFilters {
  /** Case-insensitive match on the description. */
  q?: string;
  category?: string;
  type?: Transaction["type"];
  /** IST days, YYYY-MM-DD, both inclusive. */
  from?: string;
  to?: string;
}

export interface TransactionsResponse {
  transactions: Transaction[];
  /** Rows matching the filters, ignoring limit and offset. */
  total: number;
  limit: number;
  offset: number;
}

export async function getDashboard(period: Period, token: string) {
  return apiFetch<DashboardData>(
    `/api/v1/web/dashboard?period=${period}`,
    { token }
  );
}

function filterParams(filters: TransactionFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params;
}

export async function getTransactions(
  limit: number,
  offset: number,
  token: string,
  filters: TransactionFilters = {}
) {
  const params = filterParams(filters);
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  return apiFetch<TransactionsResponse>(`/api/v1/web/transactions?${params}`, { token });
}

export interface TransactionPatch {
  description?: string;
  category?: string;
  amount_minor?: number;
  occurred_at?: string;
}

/** Changing the amount also corrects the account balance. */
export async function updateTransaction(id: number, patch: TransactionPatch, token: string) {
  return apiFetch<{ transaction: Transaction }>(`/api/v1/web/transactions/${id}`, {
    ...jsonInit("PATCH", patch),
    token,
  });
}

/** Puts the money back on the account. keepalive lets a pending delete finish while the page unloads. */
export async function deleteTransaction(id: number, token: string) {
  return apiFetch<{ status: "deleted"; id: number }>(`/api/v1/web/transactions/${id}`, {
    method: "DELETE",
    keepalive: true,
    token,
  });
}

export async function exportTransactionsCsv(filters: TransactionFilters, token: string): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/v1/web/transactions/export.csv?${filterParams(filters)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.blob();
}

export async function getBudgets(token: string) {
  return apiFetch<{ budgets: Budget[] }>("/api/v1/web/budgets", { token });
}

export async function setBudget(category: string, limit_minor: number, token: string) {
  return apiFetch<{ budget: Budget }>(`/api/v1/web/budgets/${encodeURIComponent(category)}`, {
    ...jsonInit("PUT", { limit_minor }),
    token,
  });
}

export async function deleteBudget(category: string, token: string) {
  return apiFetch<{ status: "deleted" }>(`/api/v1/web/budgets/${encodeURIComponent(category)}`, {
    method: "DELETE",
    token,
  });
}

export interface StatementRow {
  /** YYYY-MM-DD */
  date: string;
  description: string;
  amount_minor: number;
  type: "income" | "expense";
  category: string;
  /** Same day, amount and type already exists. Unticked by default in the review list. */
  duplicate: boolean;
}

export interface StatementPreview {
  rows: StatementRow[];
  /** Lines that looked like transactions but could not be read, for the user to check by hand. */
  skipped_lines: string[];
}

/** Reads the PDF and returns rows for review. Saves nothing. */
export async function previewStatement(file: File, password: string, token: string) {
  const form = new FormData();
  form.set("file", file);
  if (password) form.set("password", password);
  return apiFetch<StatementPreview>("/api/v1/web/import/statement", { method: "POST", body: form, token });
}

/** Saves the reviewed rows. Account balances are not changed. */
export async function commitStatement(account_id: number, rows: StatementRow[], token: string) {
  return apiFetch<{ imported: number }>("/api/v1/web/import/commit", {
    ...jsonInit("POST", { account_id, rows }),
    token,
  });
}

export interface PaymentProfile {
  id: number;
  provider: string;
  profile_name: string;
  linked_account_name: string;
}

export interface PaymentProfilesResponse {
  status: string;
  user_ref: string;
  profiles: PaymentProfile[];
}

export interface AccountUpsertRequest {
  user_ref: string;
  name: string;
  account_type: "cash" | "bank" | "credit";
  institution_name?: string;
  account_number_last4?: string;
  opening_balance?: number;
}

export interface PaymentProfileUpsertRequest {
  user_ref: string;
  provider: string;
  profile_name: string;
  linked_account_name: string;
}

export async function getAccounts(token: string) {
  const data = await getDashboard("monthly", token);
  return data.accounts;
}

export async function getPaymentProfiles(userRef: string, token: string) {
  return apiFetch<PaymentProfilesResponse>(
    `/api/v1/ledger/payment-profiles/${userRef}`,
    { token }
  );
}

export async function createAccount(request: AccountUpsertRequest, token: string) {
  return apiFetch<{ status: string; result: unknown }>(
    `/api/v1/ledger/accounts`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      token,
    }
  );
}

export async function getLedgerAccounts(userRef: string, token: string) {
  return apiFetch<{ accounts: Account[] }>(`/api/v1/ledger/accounts/${userRef}`, { token });
}

export interface AccountUpdate {
  name: string;
  account_type: AccountUpsertRequest["account_type"];
  institution_name: string | null;
  account_number_last4: string | null;
  /** Paise. */
  balance: number;
}

export async function updateAccount(userRef: string, account_name: string, new_data: AccountUpdate, token: string) {
  return apiFetch<{ status: string }>(`/api/v1/ledger/accounts/${userRef}`, {
    ...jsonInit("PUT", { account_name, new_data }),
    token,
  });
}

export async function deleteAccount(userRef: string, accountName: string, token: string) {
  return apiFetch<{ status: string }>(
    `/api/v1/ledger/accounts/${userRef}?account_name=${encodeURIComponent(accountName)}`,
    { method: "DELETE", token }
  );
}

/** amount_cents is paise. */
export async function addFunds(userRef: string, account_name: string, amount_cents: number, token: string) {
  return apiFetch<{ status: string }>(`/api/v1/ledger/accounts/${userRef}/add-funds`, {
    ...jsonInit("POST", { account_name, amount_cents }),
    token,
  });
}

export async function setDefaultAccount(userRef: string, account_name: string, token: string) {
  return apiFetch<{ status: string }>(`/api/v1/ledger/accounts/${userRef}/set-default`, {
    ...jsonInit("POST", { account_name }),
    token,
  });
}

export async function linkPaymentProfile(request: PaymentProfileUpsertRequest, token: string) {
  return apiFetch<{ status: string; result: unknown }>(
    `/api/v1/ledger/payment-profiles`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      token,
    }
  );
}
