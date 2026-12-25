'use client';

import { Fragment, useState } from 'react';
import { CashFlowHeader, cashAccountOf, dayKey, formatMoney, isCash, useCashVouchers } from '@/components/cash-flow/shared';
import { isCashAccount } from '@/lib/cash-vouchers';

const codeOf = (account: string) => String(account || '').split(' - ')[0].trim();

// Row for cash vouchers whose cash account was not picked or is not in this user's list.
const OTHER_CASH = 'TM';

// Each cash and company bank account: opening (= previous day's closing), receipts, payments, closing.
// Cash vouchers count on their cash account (111x). For transfers, a receipt adds to its target account and a
// payment takes from its source account; when that account is not a company bank account the voucher's
// "Tài khoản ngân hàng Công ty" is used. Matched by account number.
export default function CashFlowDailyView() {
  const { data, error } = useCashVouchers();
  const [day, setDay] = useState('');
  const shownDay = day || dayKey(new Date());

  const bankAccounts = (data?.companyBankAccounts ?? []).filter((account) => data?.listedCodes.includes(account.code)).map((account) => ({ code: account.code, name: account.name, note: account.unit ? `Đơn vị: ${account.unit}` : '' }));
  const cashAccounts = [
    ...(data?.sourceAccounts ?? []).filter((account) => isCashAccount(account.code) && data?.listedCodes.includes(account.code)).map((account) => ({ code: account.code, name: account.name, note: account.note ?? '' })),
    { code: OTHER_CASH, name: 'Tiền mặt khác', note: 'Phiếu chưa chọn tài khoản tiền mặt' },
  ];
  const accounts = [...cashAccounts, ...bankAccounts];
  const stats = new Map(accounts.map((account) => [account.code, { opening: 0, income: 0, expense: 0 }]));
  let unassigned = 0;
  for (const voucher of data?.vouchers ?? []) {
    const voucherDay = dayKey(new Date(voucher.createdAt));
    if (voucherDay > shownDay) continue;
    const own = codeOf(voucher.kind === 'chi' ? voucher.sourceAccount : voucher.targetAccount);
    const cashCode = codeOf(cashAccountOf(voucher));
    const code = isCash(voucher)
      ? (stats.has(cashCode) ? cashCode : OTHER_CASH)
      : (stats.has(own) && !isCashAccount(own) ? own : codeOf(voucher.companyBankAccount));
    const row = stats.get(code);
    const amount = voucher.kind === 'chi' ? -voucher.amount : voucher.amount;
    if (!row) {
      if (voucherDay === shownDay) unassigned += 1;
      continue;
    }
    if (voucherDay < shownDay) row.opening += amount;
    else if (amount >= 0) row.income += amount;
    else row.expense -= amount;
  }

  const isIdle = (code: string) => {
    const row = stats.get(code)!;
    return !row.opening && !row.income && !row.expense;
  };
  const groups = [
    { label: 'Tiền mặt', accounts: cashAccounts.filter((account) => account.code !== OTHER_CASH || !isIdle(OTHER_CASH)) },
    { label: 'Ngân hàng', accounts: bankAccounts },
  ];

  const shift = (step: number) => {
    const date = new Date(`${shownDay}T12:00:00`);
    date.setDate(date.getDate() + step);
    setDay(dayKey(date));
  };

  return (
    <main className="workspace-page cf-page">
      <CashFlowHeader title="Thống kê tiền theo ngày" subtitle="Mỗi tài khoản tiền mặt và ngân hàng Công ty: số tiền đầu ngày, thu vào, chi ra và số tiền cuối ngày." />
      {data ? (
        <div className="cf-filter">
          <button className="cf-step" type="button" onClick={() => shift(-1)} aria-label="Ngày trước">‹</button>
          <label className="cf-date">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></svg>
            <span>Ngày</span>
            <input type="date" value={shownDay} onChange={(event) => setDay(event.target.value)} />
          </label>
          <button className="cf-step" type="button" onClick={() => shift(1)} aria-label="Ngày sau">›</button>
          <button className="cf-today" type="button" onClick={() => setDay(dayKey(new Date()))}>Hôm nay</button>
        </div>
      ) : null}
      {unassigned ? <p className="cf-warning" role="status">{unassigned} phiếu trong ngày không thuộc tài khoản nào trong bảng nên chưa được tính.</p> : null}
      <div className="cf-table-wrap">
        <table className="cf-table cf-daily-table">
          <thead>
            <tr>
              <th>Khoản mục · tài khoản</th>
              <th className="cf-money">Số tiền đầu ngày</th>
              <th className="cf-money is-in">Tổng thu vào</th>
              <th className="cf-money is-out">Tổng chi ra</th>
              <th className="cf-money">Số tiền cuối ngày</th>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><td colSpan={5} className="cf-table-empty">{error || 'Đang tải thống kê...'}</td></tr>
            ) : groups.map((group) => (
              <Fragment key={group.label}>
              <tr className="cf-group-row"><th colSpan={5} scope="rowgroup">{group.label}</th></tr>
              {group.accounts.map((account) => {
              const row = stats.get(account.code)!;
              const closing = row.opening + row.income - row.expense;
              return (
                <tr key={account.code} className={isIdle(account.code) ? 'is-idle' : ''}>
                  <td><span className="cf-account"><span className="cf-code">{account.code}</span><span><b>{account.name}</b>{account.note ? <small>{account.note}</small> : null}</span></span></td>
                  <td className={`cf-money${row.opening < 0 ? ' is-out' : ''}`}>{formatMoney(row.opening)}</td>
                  <td className="cf-money cf-strong is-in">{row.income ? formatMoney(row.income) : '—'}</td>
                  <td className="cf-money cf-strong is-out">{row.expense ? formatMoney(row.expense) : '—'}</td>
                  <td className={`cf-money cf-bold${closing < 0 ? ' is-out' : ''}`}>{formatMoney(closing)}</td>
                </tr>
              );
              })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
