'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatDate, formatVnd } from '@/components/customer-directory-view';
import DirectoryToggle from '@/components/directory-toggle';
import { Icon } from '@/components/icons';
import type { Supplier } from '@/lib/suppliers';

const PAGE_SIZE = 50;
const NO_GROUP = 'none';
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

const SORTS: Record<string, (first: Supplier, second: Supplier) => number> = {
  purchased: (first, second) => second.totalPurchased - first.totalPurchased,
  outstanding: (first, second) => second.outstanding - first.outstanding,
  recent: (first, second) => (second.lastInvoiceAt ?? '').localeCompare(first.lastInvoiceAt ?? ''),
  created: (first, second) => second.createdAt.localeCompare(first.createdAt),
  name: (first, second) => first.name.localeCompare(second.name, 'vi'),
};

export default function SupplierDirectoryView() {
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ search: '', group: '', type: '', sort: 'purchased', page: 1 });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/suppliers', { cache: 'no-store' })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message);
        if (!cancelled) setSuppliers(payload.suppliers);
      })
      .catch((problem) => {
        if (!cancelled) setError((problem instanceof Error && problem.message) || 'Không thể tải danh sách nhà cung cấp.');
      });
    return () => { cancelled = true; };
  }, []);

  const groups = useMemo(() => [...new Set((suppliers ?? []).map((item) => item.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')), [suppliers]);
  const types = useMemo(() => [...new Set((suppliers ?? []).map((item) => item.type).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')), [suppliers]);
  const filtered = useMemo(() => {
    const needle = normalize(filters.search.trim());
    return (suppliers ?? [])
      .filter((item) => !filters.group || (filters.group === NO_GROUP ? !item.group : item.group === filters.group))
      .filter((item) => !filters.type || item.type === filters.type)
      .filter((item) => !needle || normalize(`${item.name} ${item.code} ${item.phone ?? ''}`).includes(needle))
      .sort(SORTS[filters.sort]);
  }, [suppliers, filters.search, filters.group, filters.type, filters.sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((filters.page - 1) * PAGE_SIZE, filters.page * PAGE_SIZE);
  const update = (change: Partial<typeof filters>) => setFilters((current) => ({ ...current, page: 1, ...change }));

  const sum = (key: 'totalPurchased' | 'outstanding') => (suppliers ?? []).reduce((total, item) => total + item[key], 0);
  const stats = [
    { label: 'Tổng nhà cung cấp', icon: 'users' as const, tone: '', value: () => suppliers!.length.toLocaleString('vi-VN') },
    { label: 'Đã từng mua', icon: 'package' as const, tone: ' users-stat-emerald', value: () => suppliers!.filter((item) => item.invoiceCount > 0).length.toLocaleString('vi-VN') },
    { label: 'Tổng đã mua (đ)', icon: 'receipt' as const, tone: ' users-stat-cyan', value: () => Math.round(sum('totalPurchased')).toLocaleString('vi-VN') },
    { label: 'Còn phải trả (đ)', icon: 'target' as const, tone: ' users-stat-violet', value: () => Math.round(sum('outstanding')).toLocaleString('vi-VN') },
  ];

  return (
    <main className="workspace-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Nhà cung cấp ERP</p>
          <h1>Danh sách nhà cung cấp</h1>
          <p className="users-subtitle">Nhà cung cấp, số tiền đã mua và công nợ phải trả, lấy tự động từ ERP.</p>
        </div>
        <div className="topbar-actions">
          <DirectoryToggle active="suppliers" />
        </div>
      </header>

      <section className="users-stats">
        {stats.map((stat) => (
          <div key={stat.label} className={`users-stat${stat.tone}`}>
            <span className="users-stat-icon"><Icon name={stat.icon} size={20} /></span>
            <div><small>{stat.label}</small><strong>{suppliers ? stat.value() : '…'}</strong></div>
          </div>
        ))}
      </section>

      <section className="users-card">
        <div className="cx-toolbar">
          <input className="cx-search" type="search" aria-label="Tìm nhà cung cấp" placeholder="Tìm tên, mã, số điện thoại…" value={filters.search} onChange={(event) => update({ search: event.target.value })} />
          <select aria-label="Nhóm nhà cung cấp" value={filters.group} onChange={(event) => update({ group: event.target.value })}>
            <option value="">Tất cả nhóm</option>
            {groups.map((group) => <option key={group} value={group}>{group}</option>)}
            <option value={NO_GROUP}>Chưa phân nhóm</option>
          </select>
          <select aria-label="Loại nhà cung cấp" value={filters.type} onChange={(event) => update({ type: event.target.value })}>
            <option value="">Tất cả loại</option>
            {types.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
          <select aria-label="Sắp xếp" value={filters.sort} onChange={(event) => update({ sort: event.target.value })}>
            <option value="purchased">Mua nhiều nhất</option>
            <option value="outstanding">Còn nợ nhiều nhất</option>
            <option value="recent">Mua gần nhất</option>
            <option value="created">Mới tạo</option>
            <option value="name">Tên A → Z</option>
          </select>
          <span className="users-count">{suppliers ? `${filtered.length.toLocaleString('vi-VN')} nhà cung cấp` : ''}</span>
        </div>

        {error ? <div className="users-empty">{error}</div> : null}
        {!suppliers && !error ? <div className="users-empty">Đang tải danh sách nhà cung cấp…</div> : null}

        {suppliers ? (
          <div className="users-table-scroll">
            <table className="users-table">
              <thead>
                <tr>
                  <th>Nhà cung cấp</th>
                  <th>Loại</th>
                  <th>Trạng thái</th>
                  <th className="cx-num">Số hóa đơn</th>
                  <th className="cx-num">Tổng đã mua</th>
                  <th className="cx-num">Còn phải trả</th>
                  <th>Mua gần nhất</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={7} className="cx-empty-row">Không có nhà cung cấp phù hợp bộ lọc.</td></tr>
                ) : rows.map((item) => (
                  <tr key={item.code}>
                    <td>
                      <div className="users-identity">
                        <span className="users-avatar">{item.name.charAt(0).toUpperCase()}</span>
                        <div>
                          <strong>{item.name}</strong>
                          <small>{item.code}{item.phone ? ` · ${item.phone}` : ''}</small>
                          {item.group ? <span className="cx-group cx-group-inline">{item.group}</span> : null}
                        </div>
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{item.type || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}><span className={`status-badge ${item.active ? 'status-connected' : 'status-disconnected'}`}>{item.active ? 'Đang hoạt động' : 'Ngừng hoạt động'}</span></td>
                    <td className="cx-num">{item.invoiceCount}</td>
                    <td className="cx-num cx-strong">{item.invoiceCount ? formatVnd(item.totalPurchased) : '—'}</td>
                    <td className={`cx-num ${item.outstanding > 0 ? 'cx-last-month' : 'cx-muted'}`}>{item.outstanding > 0 ? formatVnd(item.outstanding) : '—'}</td>
                    <td className="users-date">{formatDate(item.lastInvoiceAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {pageCount > 1 ? (
          <div className="cx-pagination">
            <button type="button" className="ghost-btn users-save" disabled={filters.page <= 1} onClick={() => update({ page: filters.page - 1 })}>← Trước</button>
            <span>Trang {filters.page} / {pageCount}</span>
            <button type="button" className="ghost-btn users-save" disabled={filters.page >= pageCount} onClick={() => update({ page: filters.page + 1 })}>Sau →</button>
          </div>
        ) : null}
      </section>
    </main>
  );
}
