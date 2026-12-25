'use client';

import { useEffect, useRef, useState } from 'react';
import { noBrowserSuggestions } from '@/components/cash-flow/shared';

export type SuggestedCustomer = { type: 'customer' | 'supplier'; code: string; name: string; phone: string; address: string };

// Fewer letters than this browse the A → Z list instead of searching.
const MIN_SEARCH_LENGTH = 2;

// Name input that suggests ERP customers and suppliers: clicking the empty field lists everyone A → Z,
// typing searches. Picking one fills phone and address.
export default function CustomerSuggest({ kind, value, onChange, onPick }: {
  kind: 'thu' | 'chi';
  value: string;
  onChange: (value: string) => void;
  onPick: (customer: SuggestedCustomer) => void;
}) {
  const [items, setItems] = useState<SuggestedCustomer[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const [hasMore, setHasMore] = useState(false);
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

  const cancel = () => {
    if (pending.current) {
      window.clearTimeout(pending.current.timer);
      pending.current.controller.abort();
      pending.current = null;
    }
    setLoading(false);
  };

  // Loads suggestions shortly after typing stops; a newer request cancels the older one.
  // `offset` continues the A → Z list below what is already shown.
  const search = (text: string, offset = 0) => {
    cancel();
    const needle = text.trim();
    const browsing = needle.length < MIN_SEARCH_LENGTH;
    if (!offset) {
      setHasMore(false);
      if (browsing) setItems([]);
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/cash-vouchers/customers?kind=${kind}&q=${encodeURIComponent(needle)}${browsing ? `&browse=1&offset=${offset}` : ''}`, { signal: controller.signal });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'Không tải được danh sách khách hàng.');
        const found: SuggestedCustomer[] = payload.customers ?? [];
        setItems((current) => (offset ? [...current, ...found] : found));
        setHasMore(Boolean(payload.hasMore));
        setError('');
        // Nothing is preselected while browsing, so Enter never picks a name by accident.
        if (!offset) setActive(browsing ? -1 : 0);
      } catch (problem) {
        if (controller.signal.aborted) return;
        if (!offset) setItems([]);
        setHasMore(false);
        setError(problem instanceof Error ? problem.message : 'Không tải được danh sách khách hàng.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, needle && !offset ? 250 : 0);
    pending.current = { timer, controller };
  };

  useEffect(() => {
    list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (customer: SuggestedCustomer) => {
    onPick(customer);
    setOpen(false);
    setQuery('');
    setItems([]);
    cancel();
  };

  const browse = () => {
    if (open) return;
    if (value.trim()) {
      // Typed but not picked yet: show its results again. A picked name stays closed.
      if (query.trim()) setOpen(true);
      return;
    }
    setQuery('');
    setOpen(true);
    search('');
  };

  const loadMore = () => {
    if (hasMore && !loading) search(query, items.length);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && !open && !value.trim()) {
      event.preventDefault();
      browse();
      return;
    }
    if (!open) return;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length) {
      event.preventDefault();
      const last = items.length - 1;
      if (event.key === 'ArrowUp') setActive((current) => (current <= 0 ? last : current - 1));
      else if (active < last) setActive(active + 1);
      else if (hasMore) loadMore();
      else setActive(0);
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

  const browsing = query.trim().length < MIN_SEARCH_LENGTH;
  const showPanel = open && (loading || items.length > 0 || Boolean(error));

  return (
    <div className="cf-picker cf-suggest">
      <input
        {...noBrowserSuggestions('customerName')}
        maxLength={150}
        placeholder="Bấm để xem danh sách, hoặc gõ tên, mã, số điện thoại"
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
        onClick={browse}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showPanel ? (
        // Inside a <label>: without preventDefault a click here would also click the input.
        <div className="cf-picker-panel" onMouseDown={(event) => event.preventDefault()} onClick={(event) => event.preventDefault()}>
          {browsing ? <p className="cf-suggest-hint">Khách hàng và nhà cung cấp, xếp theo A → Z. Gõ tên để tìm nhanh.</p> : null}
          <div ref={list} id="cf-customer-suggest" className="cf-picker-list" role="listbox" onScroll={({ currentTarget: box }) => { if (box.scrollHeight - box.scrollTop - box.clientHeight < 80) loadMore(); }}>
            {items.length ? items.map((customer, index) => (
              <div
                key={`${customer.type}:${customer.code}`}
                role="option"
                aria-selected={index === active}
                className={`cf-picker-option is-customer${index === active ? ' is-active' : ''}`}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(customer)}
              >
                <span className="cf-picker-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg></span>
                <span className="cf-picker-text">
                  <b>{customer.name}</b>
                  <small>{[customer.type === 'supplier' ? 'Nhà cung cấp' : '', [customer.phone, customer.address].filter(Boolean).join(' · ') || 'Chưa có SĐT và địa chỉ trong ERP'].filter(Boolean).join(' · ')}</small>
                </span>
                {customer.code !== customer.name ? <span className="cf-picker-code">{customer.code}</span> : null}
              </div>
            )) : <p className="cf-picker-none">{loading ? 'Đang tải danh sách...' : error}</p>}
          </div>
        </div>
      ) : null}
    </div>
  );
}
