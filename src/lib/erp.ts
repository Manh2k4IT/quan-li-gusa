import { dashboardData } from '@/data/dashboard';
import { cleanEnvValue, getErpBaseUrl, isErpOverload, isErpPaused, listErpRows, runErpReport } from '@/lib/erp-client';
import { deriveFromErp, getErpDocuments, getErpSalesSyncedAt, type ErpDoc } from '@/lib/erp-mirror';
import { readErpSnapshot } from '@/lib/erp-snapshot';

type ErpMetricTone = 'up' | 'down' | 'neutral';

export type ErpDashboardPayload = {
  metrics?: Array<{ label: string; value: string; change?: string; tone?: ErpMetricTone }>;
  monthlyPerformance?: Array<{ label: string; revenue: number; expenses: number; profit: number }>;
  monthlyOrderComparison?: Array<{ label: string; total: number; delta: number; change: string }>;
  aiPlan?: string[];
  revenueBars?: number[];
  pipeline?: Array<{ name: string; value: number }>;
  aiMessages?: string[];
  modules?: Array<{ name: string; status: string; icon: string; color: string }>;
  [key: string]: unknown;
};

function toNumber(value: unknown) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

const formatVnd = (value: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value);

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const OUTSTANDING_MAX_AGE_MS = 15 * 60_000;
// Older than this, the copied figures are labelled as out of date.
const STALE_AFTER_MS = 30 * 60_000;

const FASHION_QUAN_4_WAREHOUSE = 'Kho Thời Trang Q4 - CTTGVN';
const FABRIC_QUAN_4_WAREHOUSE = 'Kho vải Quận 4 - CTTGVN';

type ErpWarehouseMonthly = { label: string; quantity: number; revenue: number; expenses: number; orders: number };

export type ErpWarehouseReport = {
  warehouse: string;
  itemGroup: string;
  totalRevenue: number;
  totalQuantity: number;
  totalOrders: number;
  monthlySummary: ErpWarehouseMonthly[];
  topProducts: Array<{ name: string; quantity: number; revenue: number }>;
  revenueChange: number;
  selectedMonth: number;
  selectedRevenue: number;
  selectedQuantity: number;
  selectedOrders: number;
  selectedPreviousRevenue: number;
  selectedPreviousQuantity: number;
  selectedPreviousOrders: number;
  selectedExpenses: number;
  selectedProfit: number;
  selectedPnlRevenue: number;
  financialDataAvailable: boolean;
  dataStatus: 'live' | 'stale';
  warningMessage?: string;
};

const ERP_COMPANY_ALIASES = [
  'CONG TY TNHH GUSA VIET NAM',
  'Công ty TNHH GUSA Việt Nam',
  'Cong ty TNHH GUSA Viet Nam',
  'GUSA VIET NAM',
  'GUSA Viet Nam',
  'CÔNG TY TNHH GUSA VIỆT NAM',
  'CTTNHH GUSA VIET NAM',
];

function normalizeErpCompanyName(value: unknown) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// The company name exactly as ERP spells it; reports reject any other spelling.
function getErpCompanyName() {
  return readErpSnapshot('company', DAY_MS, async () => {
    const rows = await listErpRows('Company', { fields: ['name'], limit: 50 });
    const names = rows.map((item) => String(item.name ?? '')).filter(Boolean);
    const candidates = [cleanEnvValue(process.env.ERP_COMPANY), ...ERP_COMPANY_ALIASES].filter(Boolean).map(normalizeErpCompanyName);
    const match = names.find((name) => {
      const normalized = normalizeErpCompanyName(name);
      return candidates.some((candidate) => normalized.includes(candidate) || candidate.includes(normalized));
    }) ?? names.find((name) => /gusa/i.test(name)) ?? names[0];
    if (!match) throw new Error('ERP returned no company');
    return match;
  });
}

export function getErpConfigStatus() {
  return {
    source: getErpBaseUrl(),
    apiKeyConfigured: Boolean(cleanEnvValue(process.env.ERP_API_KEY)),
    apiSecretConfigured: Boolean(cleanEnvValue(process.env.ERP_API_SECRET)),
  };
}

// Judged from the last sync instead of asking ERP again on every page view.
export async function checkErpConnection() {
  const syncedAt = await getErpSalesSyncedAt();
  const connected = !isErpPaused() && syncedAt !== null && Date.now() - syncedAt.getTime() < STALE_AFTER_MS;
  return { connected, status: connected ? 'connected' as const : 'unreachable' as const, lastSyncAt: syncedAt?.toISOString() ?? null };
}


type ProfitAndLoss = { income: number; expenses: number; profit: number; monthlyPerformance: Array<{ label: string; revenue: number; expenses: number; profit: number }> };

function getProfitAndLossSummary(periodicity: 'Yearly' | 'Monthly', year: number): Promise<ProfitAndLoss> {
  // Closed years barely change; the running year is refreshed hourly.
  const maxAge = year < new Date().getFullYear() ? DAY_MS : HOUR_MS;
  return readErpSnapshot(`profit-loss:${periodicity}:${year}`, maxAge, () => fetchProfitAndLossSummary(periodicity, year));
}

async function fetchProfitAndLossSummary(periodicity: 'Yearly' | 'Monthly', year: number): Promise<ProfitAndLoss> {
  const message = await runErpReport<{
    report_summary?: Array<{ label?: string; value?: number | string }>;
    chart?: { data?: { labels?: string[]; datasets?: Array<{ name?: string; values?: Array<number | string> }> } };
  }>('Profit and Loss Statement', {
    company: await getErpCompanyName(),
    from_fiscal_year: String(year),
    to_fiscal_year: String(year),
    from_date: `${year}-01-01`,
    to_date: `${year}-12-31`,
    periodicity,
    filter_based_on: 'Fiscal Year',
    include_default_book_entries: 1,
  });

  const summary = message.report_summary ?? [];
  const normalizeKey = (value: string) => normalizeErpText(value);
  const getSummaryValue = (...keys: string[]) => {
    const matches = keys.map((key) => normalizeKey(key));
    const entry = summary.find((item) => {
      const label = normalizeKey(String(item.label ?? ''));
      return matches.some((match) => label.includes(match) || match.includes(label));
    });
    return toNumber(entry?.value);
  };

  const income = getSummaryValue('Tổng thu nhập', 'Total Income', 'Income', 'Thu nhập', 'Doanh thu', 'Revenue');
  const expenses = getSummaryValue('Tổng chi phí', 'Total Expense', 'Expense', 'Chi phí', 'Cost', 'Expenses');
  const profit = getSummaryValue('Lợi nhuận', 'Net Profit', 'Profit', 'Lãi/lỗ', 'Net Income');

  const chart = message.chart?.data;
  const datasets = chart?.datasets ?? [];
  const getValues = (...keys: string[]) => {
    const normalizedKeys = keys.map((key) => normalizeKey(key));
    const dataset = datasets.find((entry) => {
      const name = normalizeKey(String(entry.name ?? ''));
      return normalizedKeys.some((key) => name.includes(key) || key.includes(name));
    });
    return (dataset?.values ?? []).map((value) => toNumber(value));
  };

  const incomeValues = getValues('Thu nhập', 'Income', 'Revenue', 'Doanh thu', 'Total Income');
  const expenseValues = getValues('Chi phí', 'Expense', 'Costs', 'Expenses', 'Total Expense');
  const profitValues = getValues('Lãi/lỗ', 'Profit', 'Net Profit', 'Net Income', 'Profit and Loss');
  const labels = chart?.labels ?? [];
  const monthlyPerformance = labels.map((label, index) => ({
    label,
    revenue: incomeValues[index] ?? (index === labels.length - 1 ? income : 0),
    expenses: expenseValues[index] ?? (index === labels.length - 1 ? expenses : 0),
    profit: profitValues[index] ?? (index === labels.length - 1 ? profit : 0),
  }));

  return { income: income || 0, expenses: expenses || 0, profit: profit || income - expenses, monthlyPerformance };
}

const monthPrefix = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;
const lastDayOfMonth = (year: number, month: number) => `${monthPrefix(year, month)}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
const isBetween = (value: unknown, fromDate: string, toDate: string) => {
  const date = String(value ?? '').slice(0, 10);
  return date >= fromDate && date <= toDate;
};

function countOrdersByMonth(orders: ErpDoc[], year: number) {
  const totals = Array.from({ length: 12 }, (_, index) => orders.filter((order) => String(order.transaction_date ?? '').startsWith(monthPrefix(year, index + 1))).length);

  return totals.map((total, index) => {
    const previous = totals[index - 1] ?? 0;
    return {
      label: `Tháng ${index + 1}`,
      total,
      delta: total - previous,
      change: previous ? `${total >= previous ? '+' : ''}${(((total - previous) / previous) * 100).toFixed(1)}%` : 'Mới',
    };
  });
}

function countOrdersByStatus(orders: ErpDoc[]) {
  return [
    { name: 'Mới', status: 'Draft' },
    { name: 'Chờ giao hàng', status: 'To Deliver' },
    { name: 'Chờ lập hóa đơn', status: 'To Bill' },
    { name: 'Thành công', status: 'Completed' },
    { name: 'Đã hủy', status: 'Cancelled' },
  ].map(({ name, status }) => ({ name, value: orders.filter((order) => order.status === status).length }));
}


function normalizeErpText(value: unknown) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizeCostCenter(value: unknown) {
  const cleaned = normalizeErpText(value)
    .replace(/[^a-z0-9]/g, '')
    .replace(/^cno/, 'cn')
    .replace(/^cn0/, 'cn');

  return cleaned;
}

function getCostCenterCandidates(value: unknown) {
  const raw = String(value ?? '').trim();
  if (!raw) return [];

  const normalized = normalizeCostCenter(raw);
  const candidates = new Set<string>();
  candidates.add(raw);
  candidates.add(raw.replace(/cno/i, 'cn'));
  candidates.add(raw.replace(/cn/i, 'cno'));
  candidates.add(normalized);
  if (/^cn\d+$/i.test(normalized)) {
    candidates.add(`cno${normalized.slice(2)}`);
  }
  if (/^cno\d+$/i.test(normalized)) {
    candidates.add(`cn${normalized.slice(3)}`);
  }

  return [...candidates].filter(Boolean);
}

function isFabricErpItem(item: Record<string, unknown>) {
  const unit = normalizeErpText(`${item.uom ?? ''} ${item.stock_uom ?? ''}`);
  const description = normalizeErpText(`${item.item_group ?? ''} ${item.item_name ?? ''}`);
  const isMeterUnit = unit.includes('met') || unit === 'm' || unit.includes('mtr') || unit.includes('yard');
  const isFabricDescription = description.includes('vai') || description.includes('fabric') || description.includes('nguyen lieu');

  return isMeterUnit || isFabricDescription;
}

function isFashionErpItem(item: Record<string, unknown>) {
  const unit = normalizeErpText(`${item.uom ?? ''} ${item.stock_uom ?? ''}`);
  const description = normalizeErpText(`${item.item_group ?? ''} ${item.item_name ?? ''}`);
  const isPieceUnit = unit.includes('cai') || unit.includes('piece') || unit.includes('unit') || unit.includes('pcs') || unit.includes('nos');
  const isFashionDescription = description.includes('thoi trang') || description.includes('quan ao') || description.includes('fashion') || description.includes('garment');

  return !isFabricErpItem(item) && (isPieceUnit || isFashionDescription);
}

function matchesWarehouse(item: Record<string, unknown>, warehouse: string) {
  const targetWarehouse = normalizeErpText(warehouse);
  const itemWarehouse = normalizeErpText(item.warehouse ?? item.warehouse_name ?? item.warehouse_name_1 ?? item.store ?? '');
  if (!targetWarehouse) return true;
  if (!itemWarehouse) return true;

  const targetCompact = targetWarehouse.replace(/[^a-z0-9]/g, '');
  const itemCompact = itemWarehouse.replace(/[^a-z0-9]/g, '');

  const synonyms = new Set<string>([
    targetWarehouse,
    targetWarehouse.replace(/quan 4|quận 4|q4/g, 'thoi trang q4'),
    targetWarehouse.replace(/thoi trang/g, 'q4'),
    targetWarehouse.replace(/thoi trang|quan 4|quận 4|q4/g, 'thoi trang'),
    targetWarehouse.replace(/kho /g, ''),
  ]);

  return [...synonyms].some((value) => {
    const compact = value.replace(/[^a-z0-9]/g, '');
    return itemWarehouse.includes(value)
      || value.includes(itemWarehouse)
      || itemCompact.includes(compact)
      || compact.includes(itemCompact)
      || (targetCompact && itemCompact.includes(targetCompact))
      || (targetCompact && targetCompact.includes(itemCompact));
  }) || /q4|thoi trang|thoi-trang/.test(itemWarehouse) && /q4|thoi trang|thoi-trang/.test(targetWarehouse);
}

function matchesItemGroup(item: Record<string, unknown>, itemGroup: string) {
  const targetGroup = normalizeErpText(itemGroup);
  if (!targetGroup) return true;

  const groupValue = normalizeErpText(item.item_group ?? item.item_group_name ?? item.category ?? item.item_category ?? '');
  const itemName = normalizeErpText(item.item_name ?? item.name ?? '');
  const targetCompact = targetGroup.replace(/[^a-z0-9]/g, '');
  const groupCompact = groupValue.replace(/[^a-z0-9]/g, '');
  const itemNameCompact = itemName.replace(/[^a-z0-9]/g, '');

  return !groupValue
    || groupValue.includes(targetGroup)
    || targetGroup.includes(groupValue)
    || itemName.includes(targetGroup)
    || targetGroup.includes(itemName)
    || groupCompact.includes(targetCompact)
    || targetCompact.includes(groupCompact)
    || itemNameCompact.includes(targetCompact)
    || targetCompact.includes(itemNameCompact)
    || /thanh pham|fashion|garment|product/.test(groupValue + ' ' + itemName) && /thanh pham|fashion|garment|product/.test(targetGroup);
}

function matchesUnitType(item: Record<string, unknown>, unitType: 'piece' | 'meter') {
  const value = normalizeErpText(item.uom ?? item.stock_uom ?? item.unit ?? item.measurement ?? '');

  if (unitType === 'meter') {
    return isMeterUom(value)
      || /met|mtr|vai|fabric|cloth|yard/.test(value)
      || /met|mtr|vai|fabric|cloth|yard/.test(normalizeErpText(item.item_name ?? item.name ?? ''));
  }

  return /cai|piece|pcs|unit|nos|sp|hang|thanh pham|product/.test(value)
    || /cai|piece|pcs|unit|nos|sp|hang|thanh pham|product/.test(normalizeErpText(item.item_name ?? item.name ?? ''))
    || value.includes('thanh')
    || value.includes('product');
}

function matchesWarehouseReportRow(row: Record<string, unknown>, warehouse: string, itemGroup: string, unitType: 'piece' | 'meter') {
  return matchesWarehouse(row, warehouse) && matchesItemGroup(row, itemGroup) && matchesUnitType(row, unitType);
}

// The rows of ERP's "Item-wise Sales Register" report, built from the copied invoices.
function getSalesRegisterRows(invoices: ErpDoc[], fromDate: string, toDate: string, filters: { warehouse?: string; itemGroup?: string } = {}) {
  return invoices
    .filter((invoice) => Number(invoice.docstatus) === 1 && isBetween(invoice.posting_date, fromDate, toDate))
    .flatMap((invoice) => (invoice.rows ?? [])
      .filter((row) => (!filters.warehouse || row.warehouse === filters.warehouse) && (!filters.itemGroup || row.item_group === filters.itemGroup))
      .map((row): Record<string, unknown> => ({
        invoice: invoice.name,
        branch: invoice.branch,
        customer_group: invoice.customer_group,
        debit_to: invoice.debit_to,
        item_code: row.item_code,
        item_name: row.item_name,
        item_group: row.item_group,
        warehouse: row.warehouse,
        stock_qty: row.stock_qty,
        stock_uom: row.stock_uom,
        amount: row.base_net_amount,
      })));
}

type BranchProfitLoss = { income: number; expenses: number; profit: number; source: 'report' | 'ledger' };

function getErpBranchProfitLoss(year: number, month: number, costCenter: string): Promise<BranchProfitLoss> {
  const fromDate = `${monthPrefix(year, month)}-01`;
  const toDate = lastDayOfMonth(year, month);
  const now = new Date();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1;
  return readErpSnapshot(`branch-profit-loss:${costCenter}:${fromDate}`, isCurrentMonth ? HOUR_MS : DAY_MS, async () => {
    try {
      return { ...await getErpProfitLossForPeriod(fromDate, toDate, costCenter), source: 'report' as const };
    } catch (error) {
      // Reading the whole ledger is heavier than the report, so never do it because ERP is overloaded.
      if (isErpOverload(error)) throw error;
      return { ...await getErpProfitLossFromGlEntries(fromDate, toDate, costCenter), source: 'ledger' as const };
    }
  });
}

async function getErpProfitLossForPeriod(fromDate: string, toDate: string, costCenter: string) {
  const costCenterAliases = getCostCenterCandidates(costCenter);
  const message = await runErpReport<{ report_summary?: Array<{ label?: string; value?: number }> }>('Profit and Loss Statement', {
    company: await getErpCompanyName(),
    period_start_date: fromDate,
    period_end_date: toDate,
    cost_center: costCenterAliases.length > 1 ? costCenterAliases : [costCenter],
    filter_based_on: 'Date Range',
    periodicity: 'Monthly',
    include_default_book_entries: 1,
  });
  const summary = message.report_summary ?? [];
  const income = summary.find((item) => item.label?.includes('Tổng thu nhập'))?.value ?? 0;
  const expenses = summary.find((item) => item.label?.includes('Tổng chi phí'))?.value ?? 0;
  const profit = summary.find((item) => item.label?.includes('Lợi nhuận'))?.value ?? income - expenses;
  return { income, expenses, profit };
}

function getInvoiceItemRows(invoices: ErpDoc[], fromDate: string, toDate: string, costCenter?: string) {
  const costCenterCandidates = costCenter ? getCostCenterCandidates(costCenter).map((candidate) => normalizeCostCenter(candidate)) : [];
  const matchesCostCenter = (value: string) => costCenterCandidates.some((candidate) => value === candidate || value.includes(candidate) || candidate.includes(value));

  return invoices
    .filter((invoice) => Number(invoice.docstatus) !== 2 && isBetween(invoice.posting_date, fromDate, toDate))
    .filter((invoice) => {
      const invoiceCostCenter = normalizeCostCenter(invoice.cost_center);
      return !costCenterCandidates.length || !invoiceCostCenter || matchesCostCenter(invoiceCostCenter);
    })
    .flatMap((invoice) => (invoice.rows ?? []).map((row): Record<string, unknown> => ({ ...row, parent: invoice.name })))
    .filter((row) => {
      if (!costCenter) return true;
      if (row.cost_center && matchesCostCenter(normalizeCostCenter(row.cost_center))) return true;
      const warehouse = normalizeErpText(row.warehouse);
      return warehouse.includes('thoi trang') && warehouse.includes('q4');
    });
}

async function getErpProfitLossFromGlEntries(fromDate: string, toDate: string, costCenter: string) {
  const costCenterAliases = getCostCenterCandidates(costCenter);
  const allEntries = await listErpRows('GL Entry', {
    fields: ['account', 'debit', 'credit', 'cost_center'],
    filters: [['posting_date', 'between', [fromDate, toDate]], ['company', '=', await getErpCompanyName()], ['is_cancelled', '=', 0]],
    limit: 100000,
  });
  const entries = allEntries.filter((entry) => {
    const entryCostCenter = normalizeCostCenter(entry.cost_center);
    return costCenterAliases.some((candidate) => {
      const alias = normalizeCostCenter(candidate);
      return entryCostCenter === alias || entryCostCenter.startsWith(alias) || alias.startsWith(entryCostCenter);
    });
  });
  const accounts = await listErpRows('Account', { fields: ['name', 'root_type'], limit: 10000 });
  const accountTypes = new Map(accounts.map((account) => [String(account.name ?? ''), String(account.root_type ?? '')]));
  let income = 0;
  let expenses = 0;
  for (const entry of entries) {
    const net = toNumber(entry.credit) - toNumber(entry.debit);
    const rootType = accountTypes.get(String(entry.account ?? ''));
    if (rootType === 'Income') income += net;
    if (rootType === 'Expense') expenses -= net;
  }

  if (!entries.length || (!income && !expenses)) throw new Error('ERP GL Entry returned no income or expense rows for cost center');
  return { income, expenses, profit: income - expenses };
}

export async function getErpWarehouseReport(warehouse: string, itemGroup: string, unitType: 'piece' | 'meter', year = new Date().getFullYear(), selectedMonth = new Date().getMonth() + 1, costCenter?: string) {
  const { monthly, rows } = await deriveFromErp(`warehouse:${warehouse}|${itemGroup}|${unitType}|${year}|${costCenter ?? ''}`, ['Sales Invoice'], (invoices) => {
    const monthlyRows = Array.from({ length: 12 }, (_, index) => {
      const fromDate = `${monthPrefix(year, index + 1)}-01`;
      const toDate = lastDayOfMonth(year, index + 1);
      if (!costCenter) {
        const registerRows = getSalesRegisterRows(invoices, fromDate, toDate, { warehouse, itemGroup });
        if (registerRows.length) return registerRows;
      }
      return getInvoiceItemRows(invoices, fromDate, toDate, costCenter).filter((row) => matchesWarehouseReportRow(row, warehouse, itemGroup, unitType));
    });
    let matchedRows = monthlyRows.flat().filter((row) => matchesWarehouseReportRow(row, warehouse, itemGroup, unitType));
    if (!matchedRows.length && costCenter) {
      matchedRows = getInvoiceItemRows(invoices, `${year}-01-01`, `${year}-12-31`)
        .filter((row) => matchesWarehouseReportRow(row, warehouse, itemGroup, unitType) || matchesWarehouse(row, warehouse) || matchesItemGroup(row, itemGroup));
    }
    return { monthly: monthlyRows, rows: matchedRows };
  });

  const productMap = new Map<string, { name: string; quantity: number; revenue: number }>();
  for (const row of rows) {
    const sku = String(row.item_code ?? row.item_name ?? 'Không rõ');
    const current = productMap.get(sku) ?? { name: String(row.item_name ?? sku), quantity: 0, revenue: 0 };
    current.quantity += toNumber(row.qty ?? row.invoiced_qty ?? row.stock_qty);
    current.revenue += toNumber(row.amount ?? row.total ?? row.base_amount);
    productMap.set(sku, current);
  }
  const monthlySummary = monthly.map((monthRows, index) => {
    const filtered = monthRows.filter((row) => matchesWarehouseReportRow(row, warehouse, itemGroup, unitType));
    const quantity = filtered.reduce((sum, row) => sum + toNumber(row.qty ?? row.invoiced_qty ?? row.stock_qty), 0);
    const revenue = filtered.reduce((sum, row) => sum + toNumber(row.amount ?? row.total ?? row.base_amount), 0);
    const invoices = new Set(filtered.map((row) => String(row.invoice ?? row.voucher_no ?? row.parent ?? '')).filter(Boolean));
    return { label: `Tháng ${index + 1}`, quantity, revenue, expenses: 0, orders: invoices.size };
  });
  const totalRevenue = rows.reduce((sum, row) => sum + toNumber(row.amount ?? row.total ?? row.base_amount), 0);
  const totalQuantity = rows.reduce((sum, row) => sum + toNumber(row.qty ?? row.invoiced_qty ?? row.stock_qty), 0);
  const totalOrders = new Set(rows.map((row) => String(row.invoice ?? row.voucher_no ?? row.parent ?? '')).filter(Boolean)).size;
  const topProducts = [...productMap.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
  const latest = monthlySummary[new Date().getMonth()];
  const previous = monthlySummary[Math.max(new Date().getMonth() - 1, 0)];
  const selected = monthlySummary[selectedMonth - 1] ?? monthlySummary[0];
  const selectedPrevious = monthlySummary[Math.max(selectedMonth - 2, 0)] ?? monthlySummary[0];
  let selectedPnl = { income: selected.revenue, expenses: 0, profit: selected.revenue };
  let warningMessage: string | undefined;
  let financialDataAvailable = !costCenter;
  if (costCenter) {
    try {
      const { source, ...profitLoss } = await getErpBranchProfitLoss(year, selectedMonth, costCenter);
      selectedPnl = profitLoss;
      financialDataAvailable = true;
      if (source === 'ledger') warningMessage = 'Báo cáo P&L ERP không khả dụng; KPI đã được tính từ GL Entry theo cost center.';
    } catch {
      selectedPnl = { income: 0, expenses: 0, profit: 0 };
      financialDataAvailable = false;
      warningMessage = 'Chưa lấy được dữ liệu P&L ERP cho chi nhánh đã chọn; không hiển thị số liệu tài chính.';
    }
  }

  if (costCenter && selectedPnl.income > 0) {
    selected.revenue = selectedPnl.income;
  }

  if (!rows.length && costCenter) {
    const liveRevenueWarning = 'ERP không có dữ liệu bán hàng cho chi nhánh này trong khoảng thời gian đã chọn.';
    warningMessage = warningMessage ? `${warningMessage} ${liveRevenueWarning}` : liveRevenueWarning;
  }

  const syncedAt = await getErpSalesSyncedAt();
  const isStale = !syncedAt || Date.now() - syncedAt.getTime() > STALE_AFTER_MS;
  const report: ErpWarehouseReport = {
    warehouse,
    itemGroup,
    totalRevenue,
    totalQuantity,
    totalOrders,
    monthlySummary,
    topProducts,
    revenueChange: selectedPrevious.revenue ? ((selected.revenue - selectedPrevious.revenue) / selectedPrevious.revenue) * 100 : 0,
    selectedMonth,
    selectedRevenue: selected.revenue,
    selectedQuantity: selected.quantity,
    selectedOrders: selected.orders,
    selectedPreviousRevenue: selectedPrevious.revenue,
    selectedPreviousQuantity: selectedPrevious.quantity,
    selectedPreviousOrders: selectedPrevious.orders,
    selectedExpenses: selectedPnl.expenses,
    selectedProfit: selectedPnl.profit,
    selectedPnlRevenue: selectedPnl.income,
    financialDataAvailable,
    dataStatus: isStale ? 'stale' : 'live',
    warningMessage: isStale ? `ERP chưa phản hồi. Đang hiển thị dữ liệu cập nhật lúc ${syncedAt?.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) ?? 'chưa rõ'}.` : warningMessage,
  };

  report.monthlySummary[selectedMonth - 1].expenses = selectedPnl.expenses;

  return report;
}

function isMeterUom(value: unknown) {
  const uom = normalizeErpText(value);
  return uom === 'm' || uom.includes('met') || uom.includes('mtr');
}

function isFashionSalesReportRow(row: Record<string, unknown>) {
  const group = normalizeErpText(row.item_group ?? row.item_group_name ?? row.category);
  const unit = normalizeErpText(row.uom ?? row.stock_uom ?? row.unit);
  return group === 'thanh pham' && (unit.includes('cai') || unit.includes('piece') || unit.includes('pcs') || unit.includes('unit') || unit.includes('nos'));
}

// Orders placed in the period, with their item rows completed from the item list.
function getOrderRows(orders: ErpDoc[], items: ErpDoc[], fromDate: string, toDate: string) {
  const itemByCode = new Map(items.map((item) => [String(item.item_code ?? ''), item]));
  return orders
    .filter((order) => isBetween(order.transaction_date, fromDate, toDate))
    .flatMap((order) => (order.rows ?? []).map((row): Record<string, unknown> => {
      const master = itemByCode.get(String(row.item_code ?? ''));
      return {
        ...row,
        ...(master ? { item_name: master.item_name, item_group: master.item_group, stock_uom: master.stock_uom } : {}),
        parent: order.name,
        orderStatus: String(order.status ?? 'Draft'),
      };
    }));
}

export function getErpFashionPipelineData(fromDate: string, toDate: string) {
  return deriveFromErp(`fashion-progress:${fromDate}:${toDate}`, ['Sales Order', 'Item'], (orders, items) =>
    summarizeFashionOrders(getOrderRows(orders, items, fromDate, toDate)));
}

function summarizeFashionOrders(rows: Array<Record<string, unknown>>) {
  const fashionOrders = new Set<string>();
  const statusCounts = new Map<string, Set<string>>();
  const statusQuantities = new Map<string, number>();
  let totalFashionQuantity = 0;

  for (const item of rows) {
    const parent = String(item.parent ?? '');
    if (!parent || !isFashionErpItem(item)) continue;

    fashionOrders.add(parent);
    const status = String(item.orderStatus);
    const statusOrders = statusCounts.get(status) ?? new Set<string>();
    statusOrders.add(parent);
    statusCounts.set(status, statusOrders);
    const quantity = toNumber(item.qty);
    statusQuantities.set(status, (statusQuantities.get(status) ?? 0) + quantity);
    totalFashionQuantity += quantity;
  }

  const stages = [
    { status: 'Draft', name: 'Mới' },
    { status: 'To Deliver', name: 'Chờ giao hàng' },
    { status: 'To Bill', name: 'Chờ lập hóa đơn' },
    { status: 'Completed', name: 'Thành công' },
    { status: 'Cancelled', name: 'Đã hủy' },
  ];

  return stages.map(({ status, name }) => ({
    name,
    value: statusCounts.get(status)?.size ?? 0,
    quantity: statusQuantities.get(status) ?? 0,
    totalFashionQuantity,
    totalFashionOrders: fashionOrders.size,
  }));
}

export function getErpFashionMonthlyComparison(year: number) {
  return deriveFromErp(`fashion-comparison:${year}`, ['Sales Invoice'], (invoices) => compareFashionMonths(invoices, year));
}

function compareFashionMonths(invoices: ErpDoc[], year: number) {
  const monthlySales = Array.from({ length: 12 }, (_, index) =>
    getSalesRegisterRows(invoices, `${monthPrefix(year, index + 1)}-01`, lastDayOfMonth(year, index + 1), { warehouse: FASHION_QUAN_4_WAREHOUSE, itemGroup: 'Thành phẩm' }));

  return monthlySales.map((rows, index) => {
    const fashionRows = rows.filter(isFashionSalesReportRow);
    const quantity = fashionRows.reduce((sum, row) => sum + toNumber(row.qty ?? row.invoiced_qty ?? row.stock_qty), 0);
    const previousRows = monthlySales[index - 1]?.filter(isFashionSalesReportRow) ?? [];
    const previousQuantity = previousRows.reduce((sum, row) => sum + toNumber(row.qty ?? row.invoiced_qty ?? row.stock_qty), 0);
    const orderNumbers = new Set(fashionRows.map((row) => String(row.voucher_no ?? row.sales_invoice ?? row.invoice ?? row.parent ?? '')).filter(Boolean));
    const previousOrderNumbers = new Set(previousRows.map((row) => String(row.voucher_no ?? row.sales_invoice ?? row.invoice ?? row.parent ?? '')).filter(Boolean));
    return {
      label: `Tháng ${index + 1}`,
      total: orderNumbers.size,
      quantity,
      delta: orderNumbers.size - previousOrderNumbers.size,
      deltaQuantity: quantity - previousQuantity,
    };
  });
}

export function getErpFabricProgress(fromDate: string, toDate: string, warehouse = FABRIC_QUAN_4_WAREHOUSE) {
  return deriveFromErp(`fabric-progress:${warehouse}:${fromDate}:${toDate}`, ['Sales Order', 'Item'], (orders, items) =>
    summarizeFabricOrders(getOrderRows(orders, items, fromDate, toDate), warehouse));
}

function summarizeFabricOrders(rows: Array<Record<string, unknown>>, warehouse: string) {
  const fabricOrders = new Set<string>();
  const statusCounts = new Map<string, Set<string>>();
  const statusMeters = new Map<string, number>();

  for (const item of rows) {
    const parent = String(item.parent ?? '');
    if (parent && matchesWarehouse(item, warehouse) && isFabricErpItem(item)) {
      fabricOrders.add(parent);
      const status = String(item.orderStatus);
      const orders = statusCounts.get(status) ?? new Set<string>();
      orders.add(parent);
      statusCounts.set(status, orders);
      statusMeters.set(status, (statusMeters.get(status) ?? 0) + toNumber(item.qty));
    }
  }

  const stages = [
    { name: 'Đơn vải mới', statuses: ['Draft'] },
    { name: 'Đang chuẩn bị vải', statuses: ['To Deliver'] },
    { name: 'Chờ xuất hóa đơn', statuses: ['To Bill'] },
    { name: 'Đã hoàn tất', statuses: ['Completed'] },
    { name: 'Đã hủy', statuses: ['Cancelled'] },
  ];
  const maxValue = Math.max(...stages.map((stage) => stage.statuses.reduce((sum, status) => sum + (statusCounts.get(status)?.size ?? 0), 0)), 1);

  return stages.map((stage) => {
    const count = stage.statuses.reduce((sum, status) => sum + (statusCounts.get(status)?.size ?? 0), 0);
    return {
      name: stage.name,
      count,
      meters: statusMeters.get(stage.statuses[0]) ?? 0,
      progress: Math.round((count / maxValue) * 100),
      owner: 'ERP GUSAZ',
      totalFabricOrders: fabricOrders.size,
    };
  });
}

export function getErpFabricMonthlyComparison(year: number, warehouse = FABRIC_QUAN_4_WAREHOUSE) {
  return deriveFromErp(`fabric-comparison:${warehouse}:${year}`, ['Sales Invoice'], (invoices) => compareFabricMonths(invoices, year, warehouse));
}

function compareFabricMonths(invoices: ErpDoc[], year: number, warehouse: string) {
  const monthlySales = Array.from({ length: 12 }, (_, index) =>
    getSalesRegisterRows(invoices, `${monthPrefix(year, index + 1)}-01`, lastDayOfMonth(year, index + 1), { warehouse, itemGroup: 'Vải' }));

  return monthlySales.map((rows, index) => {
    // The ERP report already applies warehouse + item-group filters. Keep every meter row
    // returned by that report so valid rows are not removed by inconsistent group labels.
    const meterRows = rows.filter((row) => isMeterUom(row.uom ?? row.stock_uom ?? row.unit));
    const meters = meterRows
      .reduce((sum, row) => sum + toNumber(row.qty ?? row.invoiced_qty ?? row.stock_qty), 0);
    const previousRows = monthlySales[index - 1] ?? [];
    const previousMeterRows = previousRows.filter((row) => isMeterUom(row.uom ?? row.stock_uom ?? row.unit));
    const previousMeters = previousMeterRows
      .reduce((sum, row) => sum + toNumber(row.qty ?? row.invoiced_qty ?? row.stock_qty), 0);
    const orderNumbers = new Set(meterRows.map((row) => String(row.voucher_no ?? row.sales_invoice ?? row.invoice ?? row.parent ?? '')).filter(Boolean));
    const previousOrderNumbers = new Set(previousMeterRows.map((row) => String(row.voucher_no ?? row.sales_invoice ?? row.invoice ?? row.parent ?? '')).filter(Boolean));
    return {
      label: `Tháng ${index + 1}`,
      total: orderNumbers.size,
      delta: orderNumbers.size - previousOrderNumbers.size,
      meters,
      deltaMeters: meters - previousMeters,
    };
  });
}

export type ErpProductAnalysisRow = {
  sku: string;
  name: string;
  category: string;
  businessGroup: string;
  unitPrice: number;
  soldQuantity: number;
  orderCount: number;
  revenue: number;
  stock: number;
  reorderPoint: number;
};

export function getErpProductAnalysis(fromDate = '2020-01-01', toDate = new Date().toISOString().slice(0, 10)): Promise<ErpProductAnalysisRow[]> {
  return deriveFromErp(`products:${fromDate}:${toDate}`, ['Item', 'Bin', 'Sales Invoice'], (items, bins, invoices) => {
    const getGroup = (value: unknown) => {
      const normalized = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
      if (normalized.includes('thoi trang q4') || normalized.includes('thoi trang quan 4')) return 'Thời trang Quận 4';
      if (normalized.includes('vai ben thanh')) return 'Vải Bến Thành';
      if (normalized.includes('vai quan 4')) return 'Vải Quận 4';
      return null;
    };
    const stockByKey = new Map<string, number>();
    const salesByKey = new Map<string, { quantity: number; revenue: number; orders: Set<string> }>();

    for (const bin of bins) {
      const sku = String(bin.item_code ?? '');
      const group = getGroup(bin.warehouse);
      if (!sku || !group) continue;
      const key = `${group}|${sku}`;
      stockByKey.set(key, (stockByKey.get(key) ?? 0) + toNumber(bin.actual_qty));
    }

    for (const row of getSalesRegisterRows(invoices, fromDate, toDate)) {
      const sku = String(row.item_code ?? '');
      const group = getGroup(row.branch) ?? getGroup(row.customer_group) ?? getGroup(row.debit_to);
      if (!sku || !group) continue;
      const key = `${group}|${sku}`;
      const sales = salesByKey.get(key) ?? { quantity: 0, revenue: 0, orders: new Set<string>() };
      sales.quantity += toNumber(row.stock_qty);
      sales.revenue += toNumber(row.amount);
      sales.orders.add(String(row.invoice));
      salesByKey.set(key, sales);
    }

    const itemBySku = new Map(items.map((item) => [String(item.item_code ?? item.name), item]));
    return [...new Set([...stockByKey.keys(), ...salesByKey.keys()])].flatMap((key) => {
      const separator = key.indexOf('|');
      const sku = key.slice(separator + 1);
      const item = itemBySku.get(sku);
      if (!item || Number(item.is_stock_item) !== 1) return [];
      const sales = salesByKey.get(key);
      return [{
        sku,
        name: String(item.item_name ?? item.name ?? sku),
        category: String(item.item_group ?? 'Chưa phân loại'),
        businessGroup: key.slice(0, separator),
        unitPrice: toNumber(item.standard_rate),
        soldQuantity: sales?.quantity ?? 0,
        orderCount: sales?.orders.size ?? 0,
        revenue: sales?.revenue ?? 0,
        stock: stockByKey.get(key) ?? 0,
        reorderPoint: 0,
      }];
    });
  });
}


function formatChange(current: number, previous: number) {
  if (!previous) return 'Mới';
  const change = ((current - previous) / previous) * 100;
  return `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`;
}

async function getErpDashboardSummary(): Promise<ErpDashboardPayload> {
  const currentYear = new Date().getFullYear();
  const optional = <T>(report: Promise<T>) => report.catch((error) => {
    console.warn('ERP dashboard report unavailable:', error instanceof Error ? error.message : error);
    return null;
  });
  const [counts, profitAndLoss, previousYearProfitAndLoss, monthlyReport] = await Promise.all([
    deriveFromErp(`dashboard-counts:${currentYear}`, ['Customer', 'Item', 'Sales Order'], (customers, items, orders) => {
      const isBeforeThisYear = (document: ErpDoc) => String(document.creation ?? '') < `${currentYear}-01-01`;
      return {
        customerCount: customers.length,
        previousCustomerCount: customers.filter(isBeforeThisYear).length,
        itemCount: items.length,
        previousItemCount: items.filter(isBeforeThisYear).length,
        pipelineCounts: countOrdersByStatus(orders),
        monthlyOrderComparison: countOrdersByMonth(orders, currentYear),
        // Stands in for revenue only when the profit and loss report has never been available.
        recentOrderRevenue: orders.filter((order) => Number(order.docstatus) !== 2).slice(0, 20)
          .filter((order) => order.status !== 'Draft' && order.status !== 'Cancelled')
          .reduce((sum, order) => sum + toNumber(order.grand_total), 0),
      };
    }),
    optional(getProfitAndLossSummary('Yearly', currentYear)),
    optional(getProfitAndLossSummary('Yearly', currentYear - 1)),
    optional(getProfitAndLossSummary('Monthly', currentYear)),
  ]);
  const { customerCount, previousCustomerCount, itemCount, previousItemCount, pipelineCounts, monthlyOrderComparison, recentOrderRevenue } = counts;

  const revenue = profitAndLoss?.income || recentOrderRevenue;
  const profit = profitAndLoss?.profit || 0;
  const monthlyPerformance = monthlyReport?.monthlyPerformance ?? [];
  const latestMonth = [...monthlyPerformance].reverse().find((month) => month.revenue > 0) ?? monthlyPerformance[monthlyPerformance.length - 1];
  const previousMonth = latestMonth ? monthlyPerformance[monthlyPerformance.indexOf(latestMonth) - 1] : undefined;
  const monthlyRevenueChange = latestMonth && previousMonth?.revenue
    ? ((latestMonth.revenue - previousMonth.revenue) / previousMonth.revenue) * 100
    : 0;
  const revenueChange = profitAndLoss && previousYearProfitAndLoss?.income
    ? ((profitAndLoss.income - previousYearProfitAndLoss.income) / Math.abs(previousYearProfitAndLoss.income)) * 100
    : 0;
  const profitChange = profitAndLoss && previousYearProfitAndLoss?.profit
    ? ((profitAndLoss.profit - previousYearProfitAndLoss.profit) / Math.abs(previousYearProfitAndLoss.profit)) * 100
    : 0;
  const aiPlan = latestMonth
    ? [
        monthlyRevenueChange < 0
          ? `Doanh thu tháng ${latestMonth.label} đang giảm ${Math.abs(monthlyRevenueChange).toFixed(1)}% so với tháng trước; nên rà soát kênh bán và tập trung ngân sách vào nhóm có tỷ suất lợi nhuận cao.`
          : `Doanh thu tháng ${latestMonth.label} đang tăng ${monthlyRevenueChange.toFixed(1)}%; nên duy trì nhóm sản phẩm hiệu quả và chuẩn bị tồn kho cho tháng tiếp theo.`,
        latestMonth.profit < 0
          ? 'Lợi nhuận tháng gần nhất đang âm; cần kiểm tra ngay giá vốn, chi phí bán hàng và các khoản giảm trừ doanh thu.'
          : `Biên lợi nhuận tháng gần nhất là ${((latestMonth.profit / Math.max(latestMonth.revenue, 1)) * 100).toFixed(1)}%; nên ưu tiên các đơn hàng giữ được biên này trở lên.`,
      ]
    : ['ChÃ†Â°a Ã„â€˜Ã¡Â»Â§ dÃ¡Â»Â¯ liÃ¡Â»â€¡u thÃƒÂ¡ng Ã„â€˜Ã¡Â»Æ’ Ã„â€˜Ã†Â°a ra Ã„â€˜Ã¡Â»â€¹nh hÃ†Â°Ã¡Â»â€ºng; cÃ¡ÂºÂ§n kiÃ¡Â»Æ’m tra lÃ¡ÂºÂ¡i bÃƒÂ¡o cÃƒÂ¡o kÃ¡ÂºÂ¿t quÃ¡ÂºÂ£ kinh doanh trong ERP.'];

  return {
    modules: dashboardData.modules,
    monthlyPerformance,
    monthlyOrderComparison,
    aiPlan,
    metrics: [
      { label: `Doanh thu lũy kế ${currentYear}`, value: formatVnd(revenue), change: `${revenueChange >= 0 ? '+' : ''}${revenueChange.toFixed(1)}%`, tone: revenueChange >= 0 ? 'up' : 'down' },
      { label: `Lợi nhuận lũy kế ${currentYear}`, value: formatVnd(profit), change: `${profitChange >= 0 ? '+' : ''}${profitChange.toFixed(1)}%`, tone: profitChange >= 0 ? 'up' : 'down' },
      { label: 'Khách hàng', value: String(customerCount), change: formatChange(customerCount, previousCustomerCount), tone: customerCount >= previousCustomerCount ? 'up' : 'down' },
      { label: 'Mặt hàng', value: String(itemCount), change: formatChange(itemCount, previousItemCount), tone: itemCount >= previousItemCount ? 'up' : 'down' },
    ],
    revenueBars: dashboardData.revenueBars,
    aiMessages: [
      `Đã đồng bộ ${customerCount} khách hàng từ ERP GUSAZ Desk.`,
      `Doanh thu theo báo cáo kết quả kinh doanh đang ở mức ${formatVnd(revenue)}.`,
      `Lợi nhuận sau chi phí theo ERP là ${formatVnd(profit)}.`,
      `Số lượng sản phẩm đang đồng bộ là ${itemCount}; nên kiểm tra tồn kho trong 48 giờ tới.`,
    ],
    pipeline: pipelineCounts,
  };
}

export async function getErpDashboardData(): Promise<ErpDashboardPayload | null> {
  try {
    return await getErpDashboardSummary();
  } catch (error) {
    console.error('ERP dashboard data unavailable:', error instanceof Error ? error.message : error);
    return null;
  }
}

export function getErpCustomers(): Promise<ErpDoc[]> {
  return getErpDocuments('Customer');
}

// Addresses linked to customers, one row per (address, linked customer).
export function getErpCustomerAddresses() {
  return deriveFromErp('customer-addresses', ['Address'], (addresses) =>
    addresses.flatMap(({ rows, ...address }) => (rows ?? []).map((link): Record<string, unknown> => ({ ...address, link_name: link.link_name }))));
}

export function getErpSalesInvoices(): Promise<ErpDoc[]> {
  return deriveFromErp('submitted-invoices', ['Sales Invoice'], (invoices) => invoices.filter((invoice) => Number(invoice.docstatus) === 1));
}

export function getErpSalesOrders(): Promise<ErpDoc[]> {
  return deriveFromErp('active-orders', ['Sales Order'], (orders) => orders.filter((order) => Number(order.docstatus) !== 2));
}

export type ErpOutstandingSummary = {
  total: number;
  overdue: number;
  inTerm: number;
  count: number;
  overdueCount: number;
};

// Unpaid balance of submitted Sales or Purchase Invoices, split by due date (Vietnam time).
export async function getErpOutstandingInvoices(doctype: 'Sales Invoice' | 'Purchase Invoice'): Promise<ErpOutstandingSummary> {
  // Only the unpaid invoices are saved; "overdue" is decided when read, so it stays right overnight.
  const invoices = await readErpSnapshot(`outstanding:${doctype}`, OUTSTANDING_MAX_AGE_MS, async () => {
    const pageSize = 5000;
    const unpaid: Array<{ amount: number; due: string }> = [];
    for (let start = 0; ; start += pageSize) {
      const page = await listErpRows(doctype, {
        fields: ['name', 'outstanding_amount', 'due_date'],
        filters: [['docstatus', '=', 1], ['outstanding_amount', '>', 0]],
        orderBy: 'name asc',
        limit: pageSize,
        start,
      });
      unpaid.push(...page.map((invoice) => ({ amount: toNumber(invoice.outstanding_amount), due: String(invoice.due_date ?? '') })));
      if (page.length < pageSize) return unpaid;
    }
  });

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const summary: ErpOutstandingSummary = { total: 0, overdue: 0, inTerm: 0, count: 0, overdueCount: 0 };
  for (const { amount, due } of invoices) {
    summary.total += amount;
    summary.count += 1;
    if (due && due < today) {
      summary.overdue += amount;
      summary.overdueCount += 1;
    } else {
      summary.inTerm += amount;
    }
  }
  return summary;
}

// Reports the background job keeps warm, so opening a page finds them ready.
export async function refreshErpReports() {
  const year = new Date().getFullYear();
  const reports: Array<() => Promise<unknown>> = [
    () => getErpOutstandingInvoices('Sales Invoice'),
    () => getErpOutstandingInvoices('Purchase Invoice'),
    () => getProfitAndLossSummary('Yearly', year),
    () => getProfitAndLossSummary('Yearly', year - 1),
    () => getProfitAndLossSummary('Monthly', year),
  ];
  for (const report of reports) {
    if (isErpPaused()) return;
    await report().catch((error) => console.warn('ERP report failed:', error instanceof Error ? error.message : error));
  }
}
