'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiAccount } from '@/components/cash-flow/shared';

type PickerAccount = { value: string; code: string; name: string; note: string; group?: string; icon: string };

const GLYPHS: Record<string, React.ReactNode> = {
  cash: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01M18 12h.01" /></>,
  bank: <path d="M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3Z" />,
  customer: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  ledger: <><path d="M6 3h10l3 3v15H6z" /><path d="M9 9h7M9 13h7M9 17h4" /></>,
  supplier: <><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="18" r="1.8" /><circle cx="17" cy="18" r="1.8" /></>,
};

// "1111.01 - Tiền Việt Nam - Chi nhánh 01": main name "Chi nhánh 01", note "Tiền Việt Nam".
function parseAccount(value: string): PickerAccount {
  const [code, ...rest] = value.split(' - ');
  const prefix = rest.length > 1 ? rest.shift() ?? '' : '';
  return { value, code, name: rest.join(' - ') || code, note: prefix, icon: code.startsWith('112') ? 'bank' : 'cash' };
}

export const toPickerAccounts = (values: (string | ApiAccount)[]): PickerAccount[] => values.map((item) => (typeof item === 'string'
  ? parseAccount(item)
  : {
    value: item.value,
    code: item.code,
    name: item.name,
    note: item.note ?? (item.unit ? `Đơn vị: ${item.unit}` : ''),
    group: item.group,
    icon: item.icon || (String(item.code).startsWith('112') ? 'bank' : 'cash'),
  }));

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

// Searchable account list, grouped, usable from the keyboard.
export default function AccountPicker({ accounts, value, onChange, placeholder, labelId, alignRight }: {
  accounts: PickerAccount[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  labelId: string;
  alignRight?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [upward, setUpward] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const needle = normalize(query.trim());
    return accounts.filter((account) => !needle || normalize(`${account.code} ${account.name} ${account.note}`).includes(needle));
  }, [accounts, query]);

  // Lists with their own groups (Khách hàng / Nhà cung cấp) use them, others split cash / bank.
  const groups = useMemo(() => {
    const titles = accounts.some((account) => account.group)
      ? [...new Set(accounts.map((account) => account.group ?? ''))]
      : ['Tiền mặt', 'Ngân hàng'];
    const groupOf = (account: PickerAccount) => account.group ?? (account.icon === 'bank' ? 'Ngân hàng' : 'Tiền mặt');
    return titles.map((title) => ({ title, items: matches.filter((account) => groupOf(account) === title) })).filter((group) => group.items.length);
  }, [accounts, matches]);
  const ordered = groups.flatMap((group) => group.items);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => {
    list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const openPicker = () => {
    // Open upward when the dialog has no room below.
    const bounds = (root.current?.closest('dialog') ?? document.documentElement).getBoundingClientRect();
    const box = trigger.current!.getBoundingClientRect();
    const below = Math.min(bounds.bottom, window.innerHeight) - box.bottom;
    const above = box.top - Math.max(bounds.top, 0);
    setUpward(below < 340 && above > below);
    setQuery('');
    setActive(Math.max(0, ordered.findIndex((account) => account.value === value)));
    setOpen(true);
  };
  // Focus goes back to this picker's button, found from the element that made the choice.
  const choose = (next: string, from: HTMLElement) => {
    onChange(next);
    setOpen(false);
    from.closest('.cf-picker')?.querySelector<HTMLButtonElement>('.cf-picker-trigger')?.focus();
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (ordered.length) setActive((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + ordered.length) % ordered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (ordered[active]) choose(ordered[active].value, event.currentTarget as HTMLElement);
    } else if (event.key === 'Escape') {
      // Esc closes the list first, not the whole dialog.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key === 'Tab') setOpen(false);
  };

  // A saved account this user can no longer pick is still shown.
  const selected = accounts.find((account) => account.value === value) ?? (value ? parseAccount(value) : undefined);

  return (
    <div ref={root} className={`cf-picker${upward ? ' is-up' : ''}${alignRight ? ' is-right' : ''}`}>
      <button ref={trigger} className="cf-picker-trigger" type="button" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={labelId} onClick={() => (open ? setOpen(false) : openPicker())}>
        <span className="cf-picker-value">
          {selected ? <><span className="cf-picker-code">{selected.code}</span><b>{selected.name}</b></> : placeholder}
        </span>
        <svg className="cf-picker-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open ? (
        <div className="cf-picker-panel">
          <div className="cf-picker-search-wrap">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input className="cf-picker-search" type="search" placeholder="Tìm số hoặc tên tài khoản..." autoComplete="off" autoFocus value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} />
          </div>
          <div ref={list} className="cf-picker-list" role="listbox" aria-labelledby={labelId} onMouseDown={(event) => event.preventDefault()}>
            {groups.length ? groups.map((group) => (
              <div key={group.title}>
                <p className="cf-picker-group">{group.title}</p>
                {group.items.map((account) => {
                  const index = ordered.indexOf(account);
                  return (
                    <div
                      key={account.value}
                      role="option"
                      aria-selected={account.value === value}
                      className={`cf-picker-option is-${account.icon}${account.value === value ? ' is-selected' : ''}${index === active ? ' is-active' : ''}`}
                      onMouseMove={() => setActive(index)}
                      onClick={(event) => choose(account.value, event.currentTarget)}
                    >
                      <span className="cf-picker-icon"><svg viewBox="0 0 24 24" aria-hidden="true">{GLYPHS[account.icon] ?? GLYPHS.cash}</svg></span>
                      <span className="cf-picker-text"><b>{account.name}</b>{account.note ? <small>{account.note}</small> : null}</span>
                      <span className="cf-picker-code">{account.code}</span>
                      <svg className="cf-picker-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                    </div>
                  );
                })}
              </div>
            )) : <p className="cf-picker-none">Không tìm thấy tài khoản phù hợp.</p>}
          </div>
        </div>
      ) : null}
    </div>
  );
}
