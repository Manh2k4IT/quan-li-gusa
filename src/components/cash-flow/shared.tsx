'use client';

import { useEffect, useState } from 'react';
import { BANK_TRANSFER, cashAccountField, isCashAccount } from '@/lib/cash-vouchers';

// Keeps the browser's own suggestions from covering a field that asks for someone else's name, phone or
// address. Chrome ignores autocomplete="off" there but offers no saved address for a purpose it does not
// know; leaving out `name` also stops it from remembering past entries. `data-field` identifies the input.
export const noBrowserSuggestions = (field: string) => ({ 'data-field': field, autoComplete: 'voucher-contact' });

export type CashVoucher = {
  id: string;
  code: string;
  kind: 'thu' | 'chi';
  customerName: string;
  address: string;
  phone: string;
  orderCode: string;
  amount: number;
  paymentMethod: string;
  description: string;
  sourceAccount: string;
  targetAccount: string;
  companyBankAccount: string;
  createdById: string;
  createdBy: string;
  createdAt: string;
};

export type ApiAccount = { group?: string; icon?: string; code: string; name: string; note?: string; unit?: string; value: string };

export type CashVoucherPayload = {
  vouchers: CashVoucher[];
  // Only the CEO hands out accounts (Phân quyền).
  canAssign: boolean;
  canDelete: boolean;
  // CEO, Quản lý and Kế toán trưởng edit any voucher at any time; others only their own within 12 hours.
  editAnytime: boolean;
  ownerKey: string;
  // Cash and bank accounts to list in the report filter and the daily table.
  listedCodes: string[];
  paymentMethods: string[];
  sourceAccounts: ApiAccount[];
  receiptSourceAccounts: ApiAccount[];
  targetAccounts: string[];
  paymentTargetAccounts: ApiAccount[];
  companyBankAccounts: ApiAccount[];
};

// Backdrop click closes a dialog only when both the press and the release land outside its box,
// so selecting text or clicking a gap / the scrollbar inside the form never closes it.
const outsideBox = (element: HTMLElement, x: number, y: number) => {
  const box = element.getBoundingClientRect();
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
};
const onBackdrop = (event: React.MouseEvent<HTMLDialogElement>) => event.target === event.currentTarget && outsideBox(event.currentTarget, event.clientX, event.clientY);
export const backdropClose = {
  onMouseDown: (event: React.MouseEvent<HTMLDialogElement>) => {
    event.currentTarget.dataset.pressedOutside = onBackdrop(event) ? '1' : '';
  },
  onClick: (event: React.MouseEvent<HTMLDialogElement>) => {
    const dialog = event.currentTarget;
    if (dialog.dataset.pressedOutside && onBackdrop(event)) dialog.close();
    dialog.dataset.pressedOutside = '';
  },
};

export const isCash = (voucher: CashVoucher) => voucher.paymentMethod !== BANK_TRANSFER;
// Empty when no cash account was picked. Older cash vouchers may hold other accounts too; those are ignored.
export const cashAccountOf = (voucher: CashVoucher) => {
  const value = String(voucher[cashAccountField(voucher.kind)] || '');
  return isCashAccount(value) ? value : '';
};

export const formatMoney = (value: number) => Number(value || 0).toLocaleString('vi-VN');
export const formatDay = (value: string) => new Date(value).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
// YYYY-MM-DD in the browser's local time, comparable as a string.
export const dayKey = (date: Date) => date.toLocaleDateString('en-CA');

export function useCashVouchers() {
  const [data, setData] = useState<CashVoucherPayload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/cash-vouchers', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('load'))))
      .then((payload: CashVoucherPayload) => {
        if (!cancelled) setData(payload);
      })
      .catch(() => {
        if (!cancelled) setError('Không tải được dữ liệu. Vui lòng tải lại trang.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { data, setData, error };
}

export type DateRange = { from: string; to: string; preset: string };

const PRESETS = [
  { key: 'today', label: 'Hôm nay' },
  { key: '7', label: '7 ngày' },
  { key: '30', label: '30 ngày' },
  { key: 'month', label: 'Tháng này' },
];

export function rangeOf(preset: string): DateRange {
  const today = new Date();
  if (preset === 'today') return { from: dayKey(today), to: dayKey(today), preset };
  if (preset === 'month') return { from: dayKey(new Date(today.getFullYear(), today.getMonth(), 1)), to: dayKey(today), preset };
  const from = new Date();
  from.setDate(from.getDate() - (Number(preset) - 1));
  return { from: dayKey(from), to: dayKey(today), preset };
}

export const inRange = (range: DateRange, createdAt: string) => {
  const day = dayKey(new Date(createdAt));
  return (!range.from || day >= range.from) && (!range.to || day <= range.to);
};

function CalendarGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></svg>
  );
}

export function DateRangeFilter({ range, onChange, count, compact, children }: { range: DateRange; onChange: (range: DateRange) => void; count?: number; compact?: boolean; children?: React.ReactNode }) {
  // Picking a date by hand clears the preset; the start never goes past the end.
  const setDay = (field: 'from' | 'to', value: string) => {
    const next = { ...range, [field]: value, preset: '' };
    if (next.from && next.to && next.from > next.to) next[field === 'from' ? 'to' : 'from'] = value;
    onChange(next);
  };

  return (
    <div className={`cf-filter${compact ? ' is-compact' : ''}`}>
      <div className="cf-presets" role="group" aria-label="Lọc nhanh">
        {PRESETS.map((preset) => (
          <button key={preset.key} type="button" className={range.preset === preset.key ? 'is-active' : ''} onClick={() => onChange(rangeOf(preset.key))}>
            {preset.label}
          </button>
        ))}
      </div>
      <div className="cf-dates">
        <label className="cf-date"><CalendarGlyph /><span>{compact ? 'Từ' : 'Từ ngày'}</span><input type="date" value={range.from} onChange={(event) => setDay('from', event.target.value)} /></label>
        <span className="cf-date-arrow" aria-hidden="true">→</span>
        <label className="cf-date"><CalendarGlyph /><span>{compact ? 'Đến' : 'Đến ngày'}</span><input type="date" value={range.to} onChange={(event) => setDay('to', event.target.value)} /></label>
      </div>
      {children}
      {count === undefined ? null : <span className="cf-count">{count} phiếu</span>}
    </div>
  );
}

const PAGE_SIZE = 20;

// One page of a list. A page past the end (e.g. after deleting the last voucher on it) falls back to the last page.
export function pageOf<T>(items: T[], page: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  return { rows: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), page: current, pageCount };
}

export function Pager({ page, pageCount, onChange }: { page: number; pageCount: number; onChange: (page: number) => void }) {
  if (pageCount <= 1) return null;
  return (
    <nav className="cx-pagination" aria-label="Chuyển trang danh sách phiếu">
      <button type="button" className="ghost-btn users-save" disabled={page <= 1} onClick={() => onChange(page - 1)}>← Trước</button>
      <span aria-live="polite">Trang {page} / {pageCount}</span>
      <button type="button" className="ghost-btn users-save" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>Sau →</button>
    </nav>
  );
}

export function CashFlowHeader({ title, subtitle, children }: { title: string; subtitle: string; children?: React.ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <p className="eyebrow">Dòng tiền</p>
        <h1>{title}</h1>
        <p className="users-subtitle">{subtitle}</p>
      </div>
      {children}
    </header>
  );
}
