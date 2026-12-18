'use client';

import { useMemo, useState } from 'react';
import AccountPicker, { toPickerAccounts } from '@/components/cash-flow/account-picker';
import { CashFlowHeader, DateRangeFilter, dayKey, formatDay, formatMoney, rangeOf, useCashVouchers, type CashVoucher, type DateRange } from '@/components/cash-flow/shared';

// The voucher's bank account: the company account, else a 112x account in source / target.
function BankAccount({ voucher }: { voucher: CashVoucher }) {
  if (isCash(voucher)) return <span className="cf-bank"><span className="cf-code">TM</span>Tiền mặt</span>;
  const account = voucher.companyBankAccount || [voucher.targetAccount, voucher.sourceAccount].find((value) => String(value || '').startsWith('112')) || '';
  if (!account) return <>—</>;
  const [code, ...rest] = account.split(' - ');
  return <span className="cf-bank"><span className="cf-code">{code}</span>{rest.join(' - ')}</span>;
}

// Cash vouchers carry no accounts; the filter lists them as one "Tiền mặt" entry.
const CASH = '__cash__';
const isCash = (voucher: CashVoucher) => voucher.paymentMethod !== 'Chuyển khoản';

// "331.01 - Phải trả cho người bán - Chi nhánh 01" → "331.01".
const codeOf = (value: string) => String(value || '').split(' - ')[0].trim();

// Vouchers in time order with a running balance (receipts − payments).
// The balance always runs from the first voucher, so it stays right whatever range is shown.
export default function CashFlowReportView() {
  const { data, error } = useCashVouchers();
  const [range, setRange] = useState<DateRange>(() => rangeOf('7'));
  const [account, setAccount] = useState('');

  // Every account a voucher can use, once each by code: cash, bank, then the receipt / payment lists.
  const accounts = useMemo(() => {
    if (!data) return [];
    const all = [
      { value: CASH, code: 'TM', name: 'Tiền mặt', note: 'Phiếu thu / chi tiền mặt', icon: 'cash', group: 'Phương thức thanh toán' },
      ...toPickerAccounts(data.sourceAccounts).map((item) => ({ ...item, group: item.icon === 'bank' ? 'Ngân hàng (112)' : 'Tiền mặt (111)' })),
      ...toPickerAccounts(data.receiptSourceAccounts).map((item) => ({ ...item, group: `Phiếu thu · ${item.group}` })),
      ...toPickerAccounts(data.paymentTargetAccounts),
    ];
    const seen = new Set<string>();
    return all.filter((item) => !seen.has(item.code) && seen.add(item.code));
  }, [data]);
  const accountCode = codeOf(account);
  const usesAccount = (voucher: CashVoucher) => !accountCode
    || (account === CASH ? isCash(voucher) : !isCash(voucher) && [voucher.sourceAccount, voucher.targetAccount, voucher.companyBankAccount].some((value) => codeOf(value) === accountCode));

  const sorted = (data?.vouchers ?? []).slice().sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.code.localeCompare(second.code));
  const rows: { voucher: CashVoucher; balance: number }[] = [];
  let balance = 0;
  for (const voucher of sorted) {
    if (!usesAccount(voucher)) continue;
    balance += voucher.kind === 'chi' ? -voucher.amount : voucher.amount;
    const day = dayKey(new Date(voucher.createdAt));
    if ((range.from && day < range.from) || (range.to && day > range.to)) continue;
    rows.push({ voucher, balance });
  }

  return (
    <main className="workspace-page cf-page">
      <CashFlowHeader title="Báo cáo thu/chi" subtitle="Các phiếu theo thứ tự thời gian, số dư cộng dồn = tổng thu − tổng chi." />
      {data ? (
        <DateRangeFilter range={range} onChange={setRange}>
          <div className="cf-account-filter">
            <span id="cf-report-account" className="sr-only">Lọc theo tài khoản</span>
            <AccountPicker accounts={accounts} value={account} onChange={setAccount} placeholder="Tất cả tài khoản" labelId="cf-report-account" alignRight />
            {account ? <button type="button" className="cf-account-clear" aria-label="Bỏ lọc tài khoản" onClick={() => setAccount('')}>×</button> : null}
          </div>
        </DateRangeFilter>
      ) : null}
      <div className="cf-table-wrap">
        <table className="cf-table cf-report-table">
          <thead>
            <tr>
              <th rowSpan={2}>Số phiếu</th><th rowSpan={2}>Ngày</th><th rowSpan={2}>Diễn giải</th>
              <th colSpan={2} className="cf-group">Số tiền</th>
              <th rowSpan={2} className="cf-money">Số dư</th><th rowSpan={2}>Tài khoản / tiền mặt</th>
            </tr>
            <tr><th className="cf-money is-in">Thu</th><th className="cf-money is-out">Chi</th></tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><td colSpan={7} className="cf-table-empty">{error || 'Đang tải báo cáo...'}</td></tr>
            ) : !rows.length ? (
              <tr><td colSpan={7} className="cf-table-empty">{!sorted.length ? 'Chưa có phiếu thu chi nào.' : account === CASH ? 'Không có phiếu tiền mặt nào trong khoảng ngày này.' : account ? 'Không có phiếu nào của tài khoản này trong khoảng ngày này.' : 'Không có phiếu nào trong khoảng ngày này.'}</td></tr>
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
