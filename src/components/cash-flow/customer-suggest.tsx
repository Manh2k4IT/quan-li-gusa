'use client';

import { useEffect, useRef, useState } from 'react';

export type SuggestedCustomer = { code: string; name: string; phone: string; address: string };

// Customer name input that suggests ERP customers while typing; picking one fills phone and address.
export default function CustomerSuggest({ value, onChange, onPick }: {
  value: string;
  onChange: (value: string) => void;
  onPick: (customer: SuggestedCustomer) => void;
}) {
  const [items, setItems] = useState<SuggestedCustomer[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  // Only text the user typed triggers a search, not a picked name or a reset form.
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);

  const pending = useRef<{ timer: number; controller: AbortController } | null>(null);

  useEffect(() => () => {
    if (pending.current) {
      window.clearTimeout(pending.current.timer);
      pending.current.controller.abort();
    }
  }, []);

  // Searches ERP shortly after typing stops; a newer keystroke cancels the older search.
  const search = (text: string) => {
    if (pending.current) {
      window.clearTimeout(pending.current.timer);
      pending.current.controller.abort();
      pending.current = null;
    }
    const needle = text.trim();
    if (needle.length < 2) {
      setItems([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/cash-vouchers/customers?q=${encodeURIComponent(needle)}`, { signal: controller.signal });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'Không tải được danh sách khách hàng.');
        setItems(payload.customers ?? []);
        setError('');
        setActive(0);
      } catch (problem) {
        if (controller.signal.aborted) return;
        setItems([]);
        setError(problem instanceof Error ? problem.message : 'Không tải được danh sách khách hàng.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    pending.current = { timer, controller };
  };

  useEffect(() => {
    list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (customer: SuggestedCustomer) => {
    onPick(customer);
    setOpen(false);
    setQuery('');
    search('');
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || !query.trim()) return;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length) {
      event.preventDefault();
      setActive((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (event.key === 'Enter' && items[active]) {
      event.preventDefault();
      pick(items[active]);
    } else if (event.key === 'Escape') {
      // Esc closes the suggestions first, not the whole dialog.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  const showPanel = open && query.trim().length >= 2 && (loading || items.length > 0 || Boolean(error));

  return (
    <div className="cf-picker cf-suggest">
      <input
        name="customerName"
        maxLength={150}
        autoComplete="off"
        placeholder="Gõ tên, mã hoặc số điện thoại khách để tìm"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showPanel}
        aria-controls="cf-customer-suggest"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setQuery(event.target.value);
          search(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showPanel ? (
        <div className="cf-picker-panel">
          <div ref={list} id="cf-customer-suggest" className="cf-picker-list" role="listbox" onMouseDown={(event) => event.preventDefault()}>
            {items.length ? items.map((customer, index) => (
              <div
                key={customer.code}
                role="option"
                aria-selected={index === active}
                className={`cf-picker-option is-customer${index === active ? ' is-active' : ''}`}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(customer)}
              >
                <span className="cf-picker-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg></span>
                <span className="cf-picker-text">
                  <b>{customer.name}</b>
                  <small>{[customer.phone, customer.address].filter(Boolean).join(' · ') || 'Chưa có SĐT và địa chỉ trong ERP'}</small>
                </span>
                {customer.code !== customer.name ? <span className="cf-picker-code">{customer.code}</span> : null}
              </div>
            )) : <p className="cf-picker-none">{loading ? 'Đang tìm trong ERP...' : error}</p>}
          </div>
        </div>
      ) : null}
    </div>
  );
}
