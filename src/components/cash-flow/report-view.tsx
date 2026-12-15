'use client';

import { useState } from 'react';
import { CashFlowHeader, DateRangeFilter, dayKey, formatDay, formatMoney, rangeOf, useCashVouchers, type CashVoucher, type DateRange } from '@/components/cash-flow/shared';

// The voucher's bank account: the company account, else a 112x account in source / target.
function BankAccount({ voucher }: { voucher: CashVoucher }) {
  const account = voucher.companyBankAccount || [voucher.targetAccount, voucher.sourceAccount].find((value) => String(value || '').startsWith('112')) || '';
  if (!account) return <>—</>;
  const [code, ...rest] = account.split(' - ');
  return <span className="cf-bank"><span className="cf-code">{code}</span>{rest.join(' - ')}</span>;
}

// Vouchers in time order with a running balance (receipts − payments).
// The balance always runs from the first voucher, so it stays right whatever range is shown.
export default function CashFlowReportView() {
  const { data, error } = useCashVouchers();
  const [range, setRange] = useState<DateRange>(() => rangeOf('7'));

  const sorted = (data?.vouchers ?? []).slice().sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.code.localeCompare(second.code));
  const rows: { voucher: CashVoucher; balance: number }[] = [];
  let balance = 0;
  for (const voucher of sorted) {
    balance += voucher.kind === 'chi' ? -voucher.amount : voucher.amount;
    const day = dayKey(new Date(voucher.createdAt));
    if ((range.from && day < range.from) || (range.to && day > range.to)) continue;
    rows.push({ voucher, balance });
  }

  return (
    <main className="workspace-page cf-page">
      <CashFlowHeader title="Báo cáo thu/chi" subtitle="Các phiếu theo thứ tự thời gian, số dư cộng dồn = tổng thu − tổng chi." />
      {data ? <DateRangeFilter range={range} onChange={setRange} count={rows.length} /> : null}
      <div className="cf-table-wrap">
        <table className="cf-table cf-report-table">
          <thead>
            <tr>
              <th rowSpan={2}>Số phiếu</th><th rowSpan={2}>Ngày</th><th rowSpan={2}>Diễn giải</th>
              <th colSpan={2} className="cf-group">Số tiền</th>
              <th rowSpan={2} className="cf-money">Số dư</th><th rowSpan={2}>Số tài khoản ngân hàng</th>
            </tr>
            <tr><th className="cf-money is-in">Thu</th><th className="cf-money is-out">Chi</th></tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><td colSpan={7} className="cf-table-empty">{error || 'Đang tải báo cáo...'}</td></tr>
            ) : !rows.length ? (
              <tr><td colSpan={7} className="cf-table-empty">{sorted.length ? 'Không có phiếu nào trong khoảng ngày này.' : 'Chưa có phiếu thu chi nào.'}</td></tr>
            ) : rows.map(({ voucher, balance: running }) => {
              const isOut = voucher.kind === 'chi';
              return (
                <tr key={voucher.id}>
                  <td><b>{voucher.code}</b></td>
                  <td>{formatDay(voucher.createdAt)}</td>
                  <td className="cf-note">{voucher.description || voucher.customerName}{voucher.description ? <small>{voucher.customerName}</small> : null}</td>
                  <td className="cf-money cf-strong is-in">{isOut ? '' : formatMoney(voucher.amount)}</td>
                  <td className="cf-money cf-strong is-out">{isOut ? formatMoney(voucher.amount) : ''}</td>
                  <td className={`cf-money cf-bold${running < 0 ? ' is-out' : ''}`}>{formatMoney(running)}</td>
                  <td><BankAccount voucher={voucher} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
