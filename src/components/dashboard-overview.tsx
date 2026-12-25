'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '@/components/icons';
import type { DashboardFinance } from '@/app/api/dashboard-finance/route';
import type { ErpDashboardPayload, ErpOutstandingSummary } from '@/lib/erp';

const monthlyRevenue = [38, 46, 52, 60, 58, 74, 82, 88, 80, 94, 98, 106];
const monthlyProfit = [18, 24, 29, 34, 31, 41, 46, 50, 48, 58, 62, 70];
const monthlyExpenses = [20, 22, 24, 26, 27, 30, 34, 36, 35, 39, 40, 42];

const monthLabels = ['Th1', 'Th2', 'Th3', 'Th4', 'Th5', 'Th6', 'Th7', 'Th8', 'Th9', 'Th10', 'Th11', 'Th12'];

const formatVnd = (value: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value);

// Splits a trailing currency symbol off so it can be styled smaller; groups bare integers ("14817" → "14.817").
function splitKpiValue(value: string) {
  const match = value.match(/^(.*?)[\s ]*(₫|đ|VND)$/);
  const amount = (match ? match[1] : value).trim();
  return { amount: /^\d+$/.test(amount) ? Number(amount).toLocaleString('vi-VN') : amount, unit: match?.[2] ?? '' };
}

const fallbackOrderComparison = monthLabels.map((label, index) => ({
  label: `Tháng ${index + 1}`,
  total: 0,
  quantity: 0,
  delta: 0,
  change: '+0%',
}));

const fallbackOrderProgress = [
  { name: 'Khách hàng mới', progress: 82, count: 0, quantity: 0, status: 'Đang tăng', owner: 'Sales Ops' },
  { name: 'Đang giao hàng', progress: 68, count: 0, quantity: 0, status: 'Ổn định', owner: 'Logistics' },
  { name: 'Đã xác nhận', progress: 74, count: 0, quantity: 0, status: 'Tốt', owner: 'Order Desk' },
  { name: 'Hồ sơ hoàn tất', progress: 91, count: 0, quantity: 0, status: 'Xuất sắc', owner: 'Finance' },
];

const fallbackFabricProgress = [
  { name: 'Đơn vải mới', progress: 0, count: 0 },
  { name: 'Đang chuẩn bị vải', progress: 0, count: 0 },
  { name: 'Chờ xuất hóa đơn', progress: 0, count: 0 },
  { name: 'Đã hoàn tất', progress: 0, count: 0 },
  { name: 'Đã hủy', progress: 0, count: 0 },
];

const fallbackFabricComparison = monthLabels.map((label) => ({ label: label.replace('Th', 'Tháng '), total: 0, delta: 0, meters: 0, deltaMeters: 0 }));

const fallbackAiSuggestions = [
  { title: 'Tăng doanh thu', detail: 'Tập trung vào nhóm khách hàng B2B với ROI cao hơn 16%, ưu tiên đầu tư kênh LinkedIn và Meta.' },
  { title: 'Cắt chi phí', detail: 'Giảm chi phí vận chuyển ở khu vực miền Trung bằng cách gom đơn và tối ưu lộ trình giao hàng.' },
  { title: 'Tồn kho', detail: 'Đặt lại 12% nguyên liệu gốc cho sản phẩm A và B để tránh thiếu hàng trong 2 tuần tới.' },
];

const yearOptions = [2024, 2025, 2026];

export default function DashboardOverview({ erpData }: { erpData: ErpDashboardPayload | null }) {
  const [year, setYear] = useState(2026);
  const [month, setMonth] = useState(8);
  // Bumped by every "Tải lại" link to refetch the dashboard data.
  const [reloadKey, setReloadKey] = useState(0);
  const [liveErpData, setLiveErpData] = useState<ErpDashboardPayload | null>(erpData);
  const resolvedErpData = liveErpData ?? erpData;
  const erpConnected = Boolean(resolvedErpData);
  const erpConnectionLabel = erpConnected ? 'Đã kết nối ERP' : 'Chưa kết nối ERP';

  useEffect(() => {
    let ignore = false;

    const loadLiveErpData = async () => {
      try {
        const csrfToken = (window as typeof window & { frappe?: { csrf_token?: string } })?.frappe?.csrf_token;
        if (!csrfToken || erpData) {
          return;
        }

        const filters = {
          company: 'CONG TY TNHH GUSA VIET NAM',
          from_fiscal_year: String(year),
          to_fiscal_year: String(year),
          from_date: `${year}-01-01`,
          to_date: `${year}-12-31`,
          periodicity: 'Yearly',
          filter_based_on: 'Fiscal Year',
          include_default_book_entries: 1,
        };

        const response = await fetch('https://gusaz.com/api/method/frappe.desk.query_report.run', {
          method: 'POST',
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Frappe-CSRF-Token': csrfToken,
          },
          body: new URLSearchParams({
            report_name: 'Profit and Loss Statement',
            filters: JSON.stringify(filters),
            ignore_prepared_report: 'true',
          }).toString(),
          cache: 'no-store',
        });

        if (!response.ok || ignore) {
          return;
        }

        const payload = await response.json() as { message?: { report_summary?: Array<{ label?: string; value?: number | string }>; chart?: { labels?: string[]; datasets?: Array<{ name?: string; values?: Array<number | string> }> } } };
        const summary = payload.message?.report_summary ?? [];
        const dataset = payload.message?.chart?.datasets ?? [];
        const labels = payload.message?.chart?.labels ?? [];
        const findSummaryValue = (...keys: string[]) => {
          const normalized = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          const targetKeys = keys.map(normalized);
          const match = summary.find((entry) => {
            const label = normalized(String(entry.label ?? ''));
            return targetKeys.some((key) => label.includes(key) || key.includes(label));
          });
          return Number(match?.value ?? 0) || 0;
        };

        const revenue = findSummaryValue('Doanh thu', 'Thu nhap', 'Income', 'Revenue', 'Total Income');
        const profit = findSummaryValue('Loi nhuan', 'Profit', 'Net Profit', 'Net Income');
        const getMonthlyValues = (...keys: string[]) => {
          const normalized = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          const targets = keys.map(normalized);
          const match = dataset.find((entry) => {
            const name = normalized(String(entry.name ?? ''));
            return targets.some((key) => name.includes(key) || key.includes(name));
          });
          return (match?.values ?? []).map((value) => Number(value) || 0);
        };

        const revenueValues = getMonthlyValues('Revenue', 'Thu nhap', 'Income', 'Doanh thu');
        const expenseValues = getMonthlyValues('Expense', 'Chi phi', 'Expenses', 'Cost');
        const profitValues = getMonthlyValues('Profit', 'Loi nhuan', 'Net Income');

        const monthlyPerformance = labels.map((label, index) => ({
          label,
          revenue: revenueValues[index] ?? 0,
          expenses: expenseValues[index] ?? 0,
          profit: profitValues[index] ?? 0,
        }));

        if (!ignore) {
          setLiveErpData({
            metrics: [
              { label: 'Doanh thu lũy kế 2026', value: formatVnd(revenue), change: '+0.0%', tone: 'up' },
              { label: 'Lợi nhuận lũy kế 2026', value: formatVnd(profit), change: '+0.0%', tone: 'up' },
              { label: 'Khách hàng', value: 'Đang đồng bộ', change: 'Trực tiếp', tone: 'up' },
              { label: 'Mặt hàng', value: 'Đang đồng bộ', change: 'Trực tiếp', tone: 'up' },
            ],
            monthlyPerformance,
            pipeline: [],
            aiPlan: ['Dữ liệu đang được đồng bộ trực tiếp từ ERP.', 'Các chỉ số sẽ cập nhật trong vài giây tiếp theo.', 'Tiếp tục theo dõi ở module báo cáo ERP.'],
            aiMessages: ['Dữ liệu ERP đang được đồng bộ trực tiếp từ Frappe.', `Doanh thu: ${formatVnd(revenue)}`, `Lợi nhuận: ${formatVnd(profit)}`],
            revenueBars: monthlyPerformance.map((item) => item.revenue),
          });
        }
      } catch {
        // keep the existing fallback when the live ERP session is unavailable
      }
    };

    if (!erpData) {
      loadLiveErpData();
    }

    return () => {
      ignore = true;
    };
  }, [erpData, year]);

  const chartData = useMemo(
    () => {
      const source = liveErpData ?? erpData;

      if (source?.monthlyPerformance?.length) {
        return source.monthlyPerformance.map((item) => ({
          label: item.label,
          revenue: item.revenue,
          expenses: item.expenses,
          profit: item.profit,
        }));
      }

      if (erpConnected) {
        return monthLabels.map((label) => ({
          label,
          revenue: 0,
          expenses: 0,
          profit: 0,
        }));
      }

      return monthLabels.map((label, index) => ({
        label,
        revenue: monthlyRevenue[index],
        expenses: monthlyExpenses[index],
        profit: monthlyProfit[index],
      }));
    },
    [erpConnected, erpData, liveErpData],
  );

  const currentMonth = chartData[month - 1] ?? chartData[0];
  const previousMonth = chartData[Math.max(month - 2, 0)] ?? chartData[0];
  const topMetrics = (resolvedErpData?.metrics?.length ? resolvedErpData.metrics.slice(0, 4) : [
        { label: 'Doanh thu lũy kế 2026', value: 'Chưa có dữ liệu', change: '—' },
        { label: 'Lợi nhuận lũy kế 2026', value: 'Chưa có dữ liệu', change: '—' },
        { label: 'Khách hàng', value: 'Chưa có dữ liệu', change: '—' },
        { label: 'Mặt hàng', value: 'Chưa có dữ liệu', change: '—' },
      ]);

  const [pipelineState, setPipelineState] = useState(() => {
    if (resolvedErpData?.pipeline?.length) {
      const maxValue = Math.max(...resolvedErpData.pipeline.map((item: { value: number }) => item.value), 1);
      return resolvedErpData.pipeline.slice(0, 5).map((item: { name: string; value: number; quantity?: number }) => ({
        name: item.name,
        progress: Math.round((item.value / maxValue) * 100),
        count: item.value,
        quantity: item.quantity ?? 0,
        status: item.value > 0 ? 'Đang xử lý' : 'Chưa có đơn',
        owner: 'ERP GUSAZ',
      }));
    }

    if (erpConnected) {
      return fallbackOrderProgress.map((item) => ({ ...item, progress: 0, count: 0, quantity: 0 }));
    }

    return fallbackOrderProgress;
  });
  const [fashionComparison, setFashionComparison] = useState(fallbackOrderComparison);
  const [fabricProgress, setFabricProgress] = useState(fallbackFabricProgress);
  const [fabricComparison, setFabricComparison] = useState(fallbackFabricComparison);
  const [benThanhProgress, setBenThanhProgress] = useState(fallbackFabricProgress);
  const [benThanhComparison, setBenThanhComparison] = useState(fallbackFabricComparison);
  const [fabricComparisonLoading, setFabricComparisonLoading] = useState(true);
  const [benThanhComparisonLoading, setBenThanhComparisonLoading] = useState(true);
  const [fashionComparisonLoading, setFashionComparisonLoading] = useState(true);
  const [aiSuggestions, setAiSuggestions] = useState(fallbackAiSuggestions);
  const [aiInsightsLoading, setAiInsightsLoading] = useState(true);

  useEffect(() => {
    const warehouse = encodeURIComponent('Kho vải Bến Thành - CTTGVN');
    let ignore = false;

    const loadDashboardData = async () => {
      setFashionComparisonLoading(true);
      setFabricComparisonLoading(true);
      setBenThanhComparisonLoading(true);

      try {
        const [pipelineProgressRes, pipelineComparisonRes, fabricProgressRes, fabricComparisonRes, benThanhProgressRes, benThanhComparisonRes] = await Promise.all([
          fetch(`/api/pipeline?year=${year}&fromMonth=${month}&toMonth=${month}&progressOnly=1`, { cache: 'no-store' }),
          fetch(`/api/pipeline?year=${year}&fromMonth=${month}&toMonth=${month}&comparisonOnly=1`, { cache: 'no-store' }),
          fetch(`/api/fabric-progress?year=${year}&month=${month}&progressOnly=1`, { cache: 'no-store' }),
          fetch(`/api/fabric-progress?year=${year}&month=${month}&comparisonOnly=1`, { cache: 'no-store' }),
          fetch(`/api/fabric-progress?year=${year}&month=${month}&progressOnly=1&warehouse=${warehouse}`, { cache: 'no-store' }),
          fetch(`/api/fabric-progress?year=${year}&month=${month}&comparisonOnly=1&warehouse=${warehouse}`, { cache: 'no-store' }),
        ]);

        const [pipelineProgress, pipelineComparison, fabricProgress, fabricComparison, benThanhProgress, benThanhComparison] = await Promise.all([
          pipelineProgressRes.ok ? pipelineProgressRes.json() : null,
          pipelineComparisonRes.ok ? pipelineComparisonRes.json() : null,
          fabricProgressRes.ok ? fabricProgressRes.json() : null,
          fabricComparisonRes.ok ? fabricComparisonRes.json() : null,
          benThanhProgressRes.ok ? benThanhProgressRes.json() : null,
          benThanhComparisonRes.ok ? benThanhComparisonRes.json() : null,
        ]);

        if (ignore) return;

        const nextPipeline = Array.isArray(pipelineProgress?.pipeline) ? pipelineProgress.pipeline : [];
        if (nextPipeline.length) {
          const maxValue = Math.max(...nextPipeline.map((item: { value?: number | string }) => Number(item.value) || 0), 1);
          setPipelineState(nextPipeline.slice(0, 5).map((item: { name?: string; value?: number | string; quantity?: number | string }) => ({
            name: item.name ?? 'Không tên',
            progress: Math.round(((Number(item.value) || 0) / maxValue) * 100),
            count: Number(item.value) || 0,
            quantity: Number(item.quantity) || 0,
            status: (Number(item.value) || 0) > 0 ? 'Đang xử lý' : 'Chưa có đơn',
            owner: 'ERP GUSAZ',
          })));
        }

        if (Array.isArray(pipelineComparison?.comparison) && pipelineComparison.comparison.length) {
          setFashionComparison(pipelineComparison.comparison);
        }

        if (Array.isArray(fabricProgress?.progress)) {
          setFabricProgress(fabricProgress.progress);
        }

        if (Array.isArray(fabricComparison?.comparison)) {
          setFabricComparison(fabricComparison.comparison);
        }

        if (Array.isArray(benThanhProgress?.progress)) {
          setBenThanhProgress(benThanhProgress.progress);
        }

        if (Array.isArray(benThanhComparison?.comparison)) {
          setBenThanhComparison(benThanhComparison.comparison);
        }

      } catch {
        // Keep the last figures when a request fails.
      } finally {
        if (!ignore) {
          setFashionComparisonLoading(false);
          setFabricComparisonLoading(false);
          setBenThanhComparisonLoading(false);
        }
      }
    };

    loadDashboardData();

    return () => {
      ignore = true;
    };
  }, [month, year, reloadKey]);

  useEffect(() => {
    let ignore = false;

    fetch('/api/dashboard-insights', { cache: 'no-store' })
      .then(async (response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (!ignore && Array.isArray(payload?.insights) && payload.insights.length) {
          setAiSuggestions(payload.insights);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!ignore) setAiInsightsLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, []);

  const orderProgress = pipelineState;

  // Money figures from ERP receivables/payables and Phiếu thu chi.
  const [finance, setFinance] = useState<DashboardFinance | null>(null);
  const [financeError, setFinanceError] = useState(false);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  useEffect(() => {
    let ignore = false;
    fetch(`/api/dashboard-finance?year=${year}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((payload: DashboardFinance) => {
        if (ignore) return;
        setFinance(payload);
        setFinanceError(false);
      })
      .catch(() => { if (!ignore) setFinanceError(true); })
      .finally(() => { if (!ignore) setLoadedAt(new Date()); });
    return () => { ignore = true; };
  }, [year, reloadKey]);

  // Asks for new ERP orders first (at most once a minute company-wide), then reads the figures again.
  const [reloading, setReloading] = useState(false);
  const reload = async () => {
    if (reloading) return;
    setReloading(true);
    await fetch('/api/erp-sync', { method: 'POST' }).catch(() => undefined);
    setReloading(false);
    setReloadKey((value) => value + 1);
  };
  const stamp = <CardFooter loadedAt={loadedAt} erpSyncedAt={finance?.erpSyncedAt ?? null} reloading={reloading} onReload={reload} />;

  const totals = chartData.reduce((sum, item) => ({
    revenue: sum.revenue + item.revenue,
    expenses: sum.expenses + item.expenses,
    profit: sum.profit + item.profit,
  }), { revenue: 0, expenses: 0, profit: 0 });
  const margin = totals.revenue ? (totals.profit / totals.revenue) * 100 : null;
  const cash = finance?.cash;
  const totalMoney = cash ? cash.cashOnHand + cash.bank : null;

  // Running balance through the year: what is left after each month's receipts and payments.
  const cashBalance = (cash?.monthly ?? []).reduce<number[]>((list, item) => [...list, (list.at(-1) ?? 0) + item.in - item.out], []);

  const revenueGrowth = previousMonth.revenue ? ((currentMonth.revenue - previousMonth.revenue) / Math.abs(previousMonth.revenue)) * 100 : null;
  const profitGrowth = previousMonth.profit ? ((currentMonth.profit - previousMonth.profit) / Math.abs(previousMonth.profit)) * 100 : null;
  const overdueRate = finance?.receivables?.total ? (finance.receivables.overdue / finance.receivables.total) * 100 : null;

  const monthOrders = (rows: Array<{ total: number; delta: number }>) => rows[month - 1] ?? { total: 0, delta: 0 };
  const segments = [
    {
      title: 'Thời trang Quận 4',
      tone: 'blue',
      unit: 'đơn',
      rows: orderProgress.map((item) => ({ label: item.name, value: item.count })),
      month: monthOrders(fashionComparison),
      loading: fashionComparisonLoading,
    },
    {
      title: 'Kho vải Quận 4',
      tone: 'orange',
      unit: 'đơn',
      rows: fabricProgress.map((item) => ({ label: item.name, value: item.count })),
      month: monthOrders(fabricComparison),
      loading: fabricComparisonLoading,
    },
    {
      title: 'Kho vải Bến Thành',
      tone: 'green',
      unit: 'đơn',
      rows: benThanhProgress.map((item) => ({ label: item.name, value: item.count })),
      month: monthOrders(benThanhComparison),
      loading: benThanhComparisonLoading,
    },
  ];

  const metricValue = (index: number) => splitKpiValue(topMetrics[index]?.value ?? '—').amount;
  const yearSelect = (
    <select className="db-select" value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Chọn năm">
      {yearOptions.map((option) => <option key={option} value={option}>Năm {option}</option>)}
    </select>
  );
  const monthSelect = (
    <select className="db-select db-select-light" value={month} onChange={(event) => setMonth(Number(event.target.value))} aria-label="Chọn tháng">
      {monthLabels.map((label, index) => <option key={label} value={index + 1}>Tháng {index + 1}</option>)}
    </select>
  );

  return (
    <div className="db">
      {/* Row 1: financial position and debts */}
      <div className="db-row db-row-top">
        <section className="db-card">
          <CardHead title="Tình hình tài chính" unit={`Năm ${year} · Đvt: triệu đồng`} />
          <div className="db-fin">
            <dl className="db-fin-col">
              <div className="db-fin-total"><dt>Tổng tiền</dt><dd>{totalMoney === null ? '—' : millions(totalMoney)}</dd></div>
              <div className="db-fin-sub"><dt>Tiền mặt</dt><dd>{cash ? millions(cash.cashOnHand) : '—'}</dd></div>
              <div className="db-fin-sub"><dt>Tiền gửi</dt><dd>{cash ? millions(cash.bank) : '—'}</dd></div>
              <div><dt>Phải thu</dt><dd>{finance?.receivables ? millions(finance.receivables.total) : '—'}</dd></div>
              <div><dt>Phải trả</dt><dd>{finance?.payables ? millions(finance.payables.total) : '—'}</dd></div>
            </dl>
            <dl className="db-fin-col">
              <div><dt>Doanh thu</dt><dd>{millions(totals.revenue)}</dd></div>
              <div><dt>Chi phí</dt><dd>{millions(totals.expenses)}</dd></div>
              <div><dt>Lợi nhuận</dt><dd className={totals.profit < 0 ? 'is-negative' : undefined}>{millions(totals.profit)}</dd></div>
              <div><dt>Tỷ suất lợi nhuận</dt><dd className={margin !== null && margin < 0 ? 'is-negative' : undefined}>{margin === null ? '—' : `${margin.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`}</dd></div>
            </dl>
          </div>
          <p className="db-note">Tiền mặt, tiền gửi lấy theo phiếu thu chi; doanh thu, chi phí, công nợ lấy từ ERP.</p>
          {stamp}
        </section>

        <DebtCard title="Nợ phải thu theo hạn nợ" summary={finance?.receivables ?? null} pending={!finance && !financeError} footer={stamp} />
        <DebtCard title="Nợ phải trả theo hạn nợ" summary={finance?.payables ?? null} pending={!finance && !financeError} footer={stamp} />
      </div>

      {/* Row 2: charts */}
      <div className="db-row db-row-half">
        <section className="db-card">
          <CardHead title="Doanh thu, chi phí, lợi nhuận" actions={yearSelect} />
          <div className="db-figures">
            <Figure value={totals.revenue} label="Doanh thu" />
            <Figure value={totals.expenses} label="Chi phí" />
            <Figure value={totals.profit} label="Lợi nhuận" />
            <span className="db-unit">Đvt: triệu đồng</span>
          </div>
          <BarLineChart
            bars={[{ values: chartData.map((item) => item.revenue), color: '#1fc7a2' }, { values: chartData.map((item) => item.expenses), color: '#c3c8cf' }]}
            line={{ values: chartData.map((item) => item.profit), color: '#f39a3a' }}
          />
          <Legend items={[['Doanh thu', '#1fc7a2'], ['Chi phí', '#c3c8cf'], ['Lợi nhuận', '#f39a3a']]} />
          {stamp}
        </section>

        <section className="db-card">
          <CardHead title="Dòng tiền" actions={yearSelect} />
          <div className="db-figures">
            <Figure value={cash?.totalIn ?? null} label="Tổng thu" />
            <Figure value={cash?.totalOut ?? null} label="Tổng chi" />
            <Figure value={cash ? cash.totalIn - cash.totalOut : null} label="Tồn" />
            <span className="db-unit">Đvt: triệu đồng</span>
          </div>
          {cash && cash.voucherCount ? (
            <BarLineChart
              stacked
              bars={[{ values: cash.monthly.map((item) => item.in), color: '#1fc7a2' }, { values: cash.monthly.map((item) => -item.out), color: '#c3c8cf' }]}
              line={{ values: cashBalance, color: '#f39a3a' }}
            />
          ) : (
            <EmptyChart text={financeError ? 'Không tải được dữ liệu dòng tiền.' : cash ? `Chưa có phiếu thu chi nào trong năm ${year}.` : 'Đang tải dữ liệu...'} />
          )}
          <Legend items={[['Thu', '#1fc7a2'], ['Chi', '#c3c8cf'], ['Tồn', '#f39a3a']]} />
          {stamp}
        </section>
      </div>

      {/* Row 3: expenses and business health */}
      <div className="db-row db-row-half">
        <section className="db-card">
          <CardHead title="Chi phí" unit={`Năm ${year} · theo phiếu chi`} />
          <div className="db-figures"><Figure value={cash?.totalOut ?? null} label="Tổng" /></div>
          <Donut items={cash?.expenses ?? []} emptyText={cash ? `Chưa có phiếu chi nào trong năm ${year}.` : 'Đang tải dữ liệu...'} />
          {stamp}
        </section>

        <section className="db-card">
          <CardHead title="Tình hình sức khỏe doanh nghiệp" unit={`Năm ${year}`} />
          <div className="db-health">
            <HealthGroup title="Khả năng sinh lời" open rows={[
              ['Biên lợi nhuận', percent(margin)],
              ['Chi phí trên doanh thu', percent(totals.revenue ? (totals.expenses / totals.revenue) * 100 : null)],
            ]} />
            <HealthGroup title={`Tăng trưởng tháng ${month} so với tháng trước`} open rows={[
              ['Doanh thu', percent(revenueGrowth, true)],
              ['Lợi nhuận', percent(profitGrowth, true)],
            ]} />
            <HealthGroup title="Công nợ" rows={[
              ['Tỷ lệ nợ phải thu quá hạn', percent(overdueRate)],
              ['Số hóa đơn bán quá hạn', finance?.receivables ? finance.receivables.overdueCount.toLocaleString('vi-VN') : '—'],
            ]} />
            <HealthGroup title="Dòng tiền" rows={[
              ['Tỷ lệ thu trên chi', cash && cash.totalOut ? `${(cash.totalIn / cash.totalOut).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} lần` : '—'],
              ['Chênh lệch thu chi (triệu đồng)', cash ? millions(cash.totalIn - cash.totalOut) : '—'],
            ]} />
          </div>
          {stamp}
        </section>
      </div>

      {/* Row 4: one coloured card per warehouse */}
      <div className="db-row db-row-third">
        {segments.map((segment) => (
          <section key={segment.title} className={`db-card db-segment is-${segment.tone}`}>
            <header className="db-segment-head">
              <h3>{segment.title}</h3>
              {monthSelect}
            </header>
            <ul className="db-segment-list">
              {segment.rows.map((row) => (
                <li key={row.label}>
                  <span>{row.label}</span>
                  <strong>{row.value.toLocaleString('vi-VN')}</strong>
                  <small>{segment.unit}</small>
                </li>
              ))}
            </ul>
            <p className="db-segment-foot">
              {segment.loading ? 'Đang tải...' : (
                <>Tháng {month}: <strong>{segment.month.total.toLocaleString('vi-VN')} đơn</strong>{' '}
                  <span className={segment.month.delta >= 0 ? 'is-up' : 'is-down'}>({segment.month.delta >= 0 ? '+' : ''}{segment.month.delta.toLocaleString('vi-VN')} so với tháng trước)</span></>
              )}
            </p>
          </section>
        ))}
      </div>

      {/* Row 5: headline counts */}
      <section className="db-card db-stats">
        <Stat icon="users" tone="orange" value={metricValue(2)} label="Khách hàng" />
        <Stat icon="package" tone="red" value={metricValue(3)} label="Mặt hàng" />
        <Stat icon="clipboard" tone="green" value={segments[0].month.total.toLocaleString('vi-VN')} label={`Đơn thời trang tháng ${month}`} />
        <Stat icon="receipt" tone="blue" value={finance?.receivables ? finance.receivables.overdueCount.toLocaleString('vi-VN') : '—'} label="Hóa đơn bán quá hạn" />
      </section>

      {/* Row 6: AI suggestions */}
      <section className="db-card">
        <CardHead title="Gợi ý từ AI" actions={<span className={`status-badge ${erpConnected ? 'status-connected' : 'status-disconnected'}`}>{erpConnectionLabel}</span>} />
        {aiInsightsLoading ? (
          <p className="db-empty">Đang tổng hợp báo cáo Sale, kế hoạch và dữ liệu ERP...</p>
        ) : (
          <div className="db-ai">
            {aiSuggestions.map((item) => (
              <article key={item.title} className="db-ai-item">
                <span className="db-ai-badge">AI</span>
                <div>
                  <h4>{item.title}</h4>
                  <p>{item.detail}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ---------- presentation helpers ----------

function millions(value: number) {
  const amount = value / 1_000_000;
  return amount.toLocaleString('vi-VN', { maximumFractionDigits: Math.abs(amount) < 100 ? 1 : 0 });
}

function percent(value: number | null, signed = false) {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${signed && value > 0 ? '+' : ''}${value.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
}

function CardHead({ title, unit, actions }: { title: string; unit?: string; actions?: ReactNode }) {
  return (
    <header className="db-card-head">
      <h3>{title}</h3>
      <div className="db-card-actions">
        {actions}
        {unit ? <span className="db-unit">{unit}</span> : null}
      </div>
    </header>
  );
}

function CardFooter({ loadedAt, erpSyncedAt, reloading, onReload }: { loadedAt: Date | null; erpSyncedAt: string | null; reloading: boolean; onReload: () => void }) {
  const syncedAt = erpSyncedAt ? new Date(erpSyncedAt) : loadedAt;
  // The date is shown only when the figures are not from today.
  const isToday = syncedAt?.toDateString() === loadedAt?.toDateString();
  return (
    <footer className="db-card-foot">
      Số liệu tính đến: {syncedAt ? syncedAt.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', ...(isToday ? {} : { day: '2-digit', month: '2-digit' }) }) : '...'}
      <button type="button" onClick={onReload} disabled={reloading}>{reloading ? 'Đang tải...' : 'Tải lại'}</button>
    </footer>
  );
}

function Figure({ value, label }: { value: number | null; label: string }) {
  return (
    <div className="db-figure">
      <strong className={value !== null && value < 0 ? 'is-negative' : undefined}>{value === null ? '—' : millions(value)}<small> triệu</small></strong>
      <span>{label}</span>
    </div>
  );
}

function DebtCard({ title, summary, pending, footer }: { title: string; summary: ErpOutstandingSummary | null; pending: boolean; footer: ReactNode }) {
  const share = summary && summary.total > 0 ? (summary.overdue / summary.total) * 100 : 0;
  return (
    <section className="db-card">
      <CardHead title={title} />
      {summary ? (
        <>
          <div className="db-debt-total"><strong>{millions(summary.total)}</strong> triệu đồng<span>Tổng · {summary.count.toLocaleString('vi-VN')} hóa đơn</span></div>
          <div className="db-debt-split">
            <div className="is-overdue"><strong>{millions(summary.overdue)} <small>triệu</small></strong><span>Quá hạn</span></div>
            <div><strong>{millions(summary.inTerm)} <small>triệu</small></strong><span>Trong hạn</span></div>
          </div>
          <div className="db-debt-bar" role="img" aria-label={`Quá hạn chiếm ${share.toFixed(0)}%`}><span style={{ width: `${share}%` }} /></div>
        </>
      ) : (
        <p className="db-empty">{pending ? 'Đang tải dữ liệu...' : 'Chưa lấy được dữ liệu từ ERP.'}</p>
      )}
      {footer}
    </section>
  );
}

function Legend({ items }: { items: Array<[string, string]> }) {
  return (
    <div className="db-legend">
      {items.map(([label, color]) => <span key={label}><i style={{ background: color }} />{label}</span>)}
    </div>
  );
}

function EmptyChart({ text }: { text: string }) {
  return <div className="db-chart-empty">{text}</div>;
}

function niceScale(min: number, max: number) {
  if (min === max) return { lo: Math.min(0, min), hi: Math.max(1, max), step: Math.max(1, max) / 4 };
  const raw = (max - min) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= raw) ?? 10) * magnitude;
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
}

// Monthly bars (side by side, or up/down when `stacked`) with a line on top; values in VND, labels in millions.
function BarLineChart({ bars, line, stacked = false }: { bars: Array<{ values: number[]; color: string }>; line: { values: number[]; color: string }; stacked?: boolean }) {
  const W = 640, H = 250, left = 52, right = 10, top = 22, bottom = 26;
  const all = [...bars.flatMap((bar) => bar.values), ...line.values];
  if (!all.some((value) => value !== 0)) return <EmptyChart text="Chưa có dữ liệu." />;
  const { lo, hi, step } = niceScale(Math.min(0, ...all), Math.max(0, ...all));
  const plotW = W - left - right, plotH = H - top - bottom;
  const y = (value: number) => top + ((hi - value) / (hi - lo)) * plotH;
  const band = plotW / 12;
  const barW = stacked ? band * 0.42 : (band * 0.62) / bars.length;
  const ticks: number[] = [];
  for (let value = lo; value <= hi + step / 2; value += step) ticks.push(value);
  const points = line.values.map((value, index) => [left + band * index + band / 2, y(value)] as const);

  return (
    <svg className="db-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Biểu đồ theo tháng">
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={left} x2={W - right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? 'db-axis-zero' : 'db-grid'} />
          <text x={left - 8} y={y(tick) + 4} textAnchor="end" className="db-tick">{millions(tick)}</text>
        </g>
      ))}
      {bars.map((bar, barIndex) => bar.values.map((value, index) => {
        const x = stacked ? left + band * index + (band - barW) / 2 : left + band * index + (band - barW * bars.length) / 2 + barW * barIndex;
        const y0 = y(Math.max(0, value)), height = Math.abs(y(value) - y(0));
        return <rect key={`${barIndex}-${index}`} x={x} y={y0} width={barW - (stacked ? 0 : 2)} height={Math.max(height, value ? 1 : 0)} fill={bar.color} />;
      }))}
      <polyline points={points.map(([px, py]) => `${px},${py}`).join(' ')} fill="none" stroke={line.color} strokeWidth={2} />
      {points.map(([px, py], index) => (
        <g key={index}>
          <circle cx={px} cy={py} r={3.5} fill="#ffffff" stroke={line.color} strokeWidth={2} />
          {line.values[index] ? <text x={px} y={py - 8} textAnchor="middle" className="db-point">{millions(line.values[index])}</text> : null}
        </g>
      ))}
      {Array.from({ length: 12 }, (_, index) => (
        <text key={index} x={left + band * index + band / 2} y={H - 6} textAnchor="middle" className="db-tick">{index + 1}</text>
      ))}
    </svg>
  );
}

const DONUT_COLORS = ['#e9496b', '#2f86de', '#8b6fd1', '#27b5e0', '#13917f', '#f5b82e'];

function Donut({ items, emptyText }: { items: Array<{ label: string; amount: number }>; emptyText: string }) {
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  if (!total) return <EmptyChart text={emptyText} />;
  const radius = 58, circumference = 2 * Math.PI * radius;
  // Where each slice starts along the ring.
  const starts = items.reduce<number[]>((list, item, index) => [...list, index ? list[index - 1] + (items[index - 1].amount / total) * circumference : 0], []);
  return (
    <div className="db-donut">
      <svg viewBox="0 0 160 160" role="img" aria-label="Cơ cấu chi phí">
        {items.map((item, index) => {
          const length = (item.amount / total) * circumference;
          const circle = (
            <circle key={item.label} cx={80} cy={80} r={radius} fill="none" stroke={DONUT_COLORS[index % DONUT_COLORS.length]} strokeWidth={30}
              strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-starts[index]} transform="rotate(-90 80 80)" />
          );
          return circle;
        })}
      </svg>
      <ul>
        {items.map((item, index) => (
          <li key={item.label}>
            <i style={{ background: DONUT_COLORS[index % DONUT_COLORS.length] }} />
            <span>{item.label}</span>
            <strong>{millions(item.amount)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HealthGroup({ title, rows, open = false }: { title: string; rows: Array<[string, string]>; open?: boolean }) {
  return (
    <details className="db-health-group" open={open}>
      <summary>{title}</summary>
      <dl>
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </details>
  );
}

function Stat({ icon, tone, value, label }: { icon: IconName; tone: string; value: string; label: string }) {
  return (
    <div className="db-stat">
      <span className={`db-stat-icon is-${tone}`}><Icon name={icon} size={22} /></span>
      <div>
        <strong>{value}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}
