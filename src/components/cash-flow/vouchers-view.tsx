'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import AccountPicker, { toPickerAccounts } from '@/components/cash-flow/account-picker';
import CustomerSuggest from '@/components/cash-flow/customer-suggest';
import { Icon } from '@/components/icons';
import {
  CashFlowHeader,
  DateRangeFilter,
  formatDay,
  formatMoney,
  inRange,
  rangeOf,
  useCashVouchers,
  type CashVoucher,
  type DateRange,
} from '@/components/cash-flow/shared';
import { BANK_TRANSFER, cashAccountField, currentAccount, editDeadline, isCashAccount } from '@/lib/cash-vouchers';

type Kind = 'thu' | 'chi';

const PAGE_SIZE = 20;

type FormState = {
  customerName: string;
  address: string;
  phone: string;
  orderCode: string;
  amount: string;
  paymentMethod: string;
  sourceAccount: string;
  targetAccount: string;
  companyBankAccount: string;
  description: string;
};

const EMPTY_FORM: FormState = { customerName: '', address: '', phone: '', orderCode: '', amount: '', paymentMethod: '', sourceAccount: '', targetAccount: '', companyBankAccount: '', description: '' };

const REQUIRED: [keyof FormState, string][] = [
  ['customerName', 'tên khách hàng'],
  ['address', 'địa chỉ'],
  ['phone', 'số điện thoại'],
  ['orderCode', 'mã đơn hàng'],
  ['amount', 'số tiền'],
];

// Backdrop click closes a dialog only when both the press and the release land outside its box,
// so selecting text or clicking a gap / the scrollbar inside the form never closes it.
const outsideBox = (element: HTMLElement, x: number, y: number) => {
  const box = element.getBoundingClientRect();
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
};
const onBackdrop = (event: React.MouseEvent<HTMLDialogElement>) => event.target === event.currentTarget && outsideBox(event.currentTarget, event.clientX, event.clientY);
const backdropClose = {
  onMouseDown: (event: React.MouseEvent<HTMLDialogElement>) => {
    event.currentTarget.dataset.pressedOutside = onBackdrop(event) ? '1' : '';
  },
  onClick: (event: React.MouseEvent<HTMLDialogElement>) => {
    const dialog = event.currentTarget;
    if (dialog.dataset.pressedOutside && onBackdrop(event)) dialog.close();
    dialog.dataset.pressedOutside = '';
  },
};

// "Còn 11 giờ 05 phút" for the time left to edit a voucher.
const formatLeft = (ms: number) => {
  const minutes = Math.ceil(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours ? `Còn ${hours} giờ ${String(minutes % 60).padStart(2, '0')} phút` : `Còn ${minutes} phút`;
};

const ArrowIn = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M4 20h16" /></svg>;
const ArrowOut = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4" /><path d="m7 9 5-5 5 5" /><path d="M4 20h16" /></svg>;

export default function CashVouchersView() {
  const { data, setData, error: loadError } = useCashVouchers();
  const [range, setRange] = useState<DateRange>(() => rangeOf('7'));
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const [kind, setKind] = useState<Kind>('thu');
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<CashVoucher | null>(null);
  const [editing, setEditing] = useState<CashVoucher | null>(null);
  // Ticks every 30 seconds so the time left to edit counts down and the pencil disappears when it runs out.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const dialog = useRef<HTMLDialogElement>(null);
  const detailDialog = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Receipts: from customers / suppliers into cash or bank. Payments: from cash or bank out to suppliers / customers.
  const pickers = useMemo(() => ({
    source: toPickerAccounts(kind === 'thu' ? data?.receiptSourceAccounts ?? [] : data?.sourceAccounts ?? []),
    target: toPickerAccounts(kind === 'thu' ? data?.targetAccounts ?? [] : data?.paymentTargetAccounts ?? []),
    company: toPickerAccounts(data?.companyBankAccounts ?? []),
    cash: toPickerAccounts(kind === 'thu' ? data?.targetAccounts ?? [] : data?.sourceAccounts ?? [])
      .filter((account) => isCashAccount(account.code))
      .map((account) => ({ ...account, group: 'Tiền mặt' })),
  }), [data, kind]);

  const vouchers = data?.vouchers ?? [];
  const shown = vouchers.filter((voucher) => inRange(range, voucher.createdAt));
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  // Deleting the last voucher on the last page falls back to the page before it.
  const currentPage = Math.min(page, pageCount);
  const pageRows = shown.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const isOut = kind === 'chi';
  // Bank transfers use the three account pickers; cash vouchers only pick a cash account.
  const isTransfer = form.paymentMethod === BANK_TRANSFER;
  const cashField = cashAccountField(kind);
  const set = (field: keyof FormState) => (value: string) => setForm((current) => ({ ...current, [field]: value }));

  // left is null when the user can edit at any time, otherwise the ms left in the 12-hour window.
  const editInfo = (voucher: CashVoucher): { can: boolean; left: number | null } => {
    if (data?.editAnytime) return { can: true, left: null };
    if (!data || voucher.createdById !== data.ownerKey) return { can: false, left: null };
    const left = editDeadline(voucher.createdAt) - now;
    return { can: left > 0, left };
  };
  const editingLeft = editing ? editInfo(editing).left : null;

  const isDirty = Object.values(form).some((value) => value.trim());
  const openCreate = (next: Kind) => {
    if (next !== kind || editing) setForm(EMPTY_FORM);
    setEditing(null);
    setKind(next);
    setFormError('');
    setNotice('');
    dialog.current?.showModal();
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>('input[name=customerName]')?.focus());
  };

  const openEdit = (voucher: CashVoucher) => {
    setEditing(voucher);
    setKind(voucher.kind);
    setForm({
      customerName: voucher.customerName,
      address: voucher.address,
      phone: voucher.phone,
      orderCode: voucher.orderCode,
      amount: Number(voucher.amount).toLocaleString('vi-VN'),
      paymentMethod: voucher.paymentMethod,
      sourceAccount: currentAccount(voucher.sourceAccount),
      targetAccount: currentAccount(voucher.targetAccount),
      companyBankAccount: voucher.companyBankAccount,
      description: voucher.description,
    });
    setFormError('');
    setNotice('');
    dialog.current?.showModal();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError('');
    const missing = REQUIRED.find(([field]) => !(field === 'orderCode' && kind === 'chi') && !form[field].trim()) ?? (!form.description.trim() ? ['description', 'diễn giải'] as const : null);
    if (missing) {
      setFormError(`Vui lòng nhập ${missing[1]}.`);
      formRef.current?.querySelector<HTMLElement>(`[name=${missing[0]}]`)?.focus();
      return;
    }
    if (!form.paymentMethod) return setFormError('Vui lòng chọn phương thức thanh toán.');
    if (isTransfer && !form.companyBankAccount) return setFormError('Vui lòng chọn tài khoản ngân hàng Công ty.');

    setSaving(true);
    try {
      const response = await fetch(editing ? `/api/cash-vouchers/${encodeURIComponent(editing.id)}` : '/api/cash-vouchers', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, kind, amount: form.amount.replace(/\D/g, '') }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'Không lưu được phiếu.');
      const voucher = payload.voucher as CashVoucher;
      setData((current) => (current ? {
        ...current,
        vouchers: editing ? current.vouchers.map((item) => (item.id === voucher.id ? voucher : item)) : [voucher, ...current.vouchers],
      } : current));
      // A new voucher goes to the top of the first page.
      if (!editing) setPage(1);
      dialog.current?.close();
      setForm(EMPTY_FORM);
      setEditing(null);
      setNotice(`${editing ? 'Đã cập nhật' : 'Đã lưu'} phiếu ${voucher.kind === 'chi' ? 'chi' : 'thu'} ${voucher.code} · ${formatMoney(voucher.amount)} đ.`);
    } catch (problem) {
      setFormError(problem instanceof Error ? problem.message : 'Không lưu được phiếu.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (voucher: CashVoucher) => {
    if (!window.confirm(`Xóa phiếu ${voucher.code} (${voucher.customerName})? Không thể hoàn tác.`)) return;
    const response = await fetch(`/api/cash-vouchers/${encodeURIComponent(voucher.id)}`, { method: 'DELETE' }).catch(() => null);
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null);
      window.alert(payload?.message || 'Không xóa được phiếu.');
      return;
    }
    setData((current) => (current ? { ...current, vouchers: current.vouchers.filter((item) => item.id !== voucher.id) } : current));
    setNotice(`Đã xóa phiếu ${voucher.code}.`);
  };

  const showDetail = (voucher: CashVoucher) => {
    setDetail(voucher);
    detailDialog.current?.showModal();
  };

  return (
    <main className="workspace-page cf-page">
      <CashFlowHeader title="Phiếu thu chi" subtitle="Lập phiếu thu tiền vào, phiếu chi tiền ra và xem các phiếu đã lập." />

      <div className="cf-actions">
        <button className="cf-action is-in" type="button" onClick={() => openCreate('thu')} disabled={!data}>
          <span className="cf-action-icon"><ArrowIn /></span>
          <span><b>Tạo phiếu thu tiền</b><small>Ghi nhận khoản tiền vào</small></span>
          <span className="cf-action-plus" aria-hidden="true">+</span>
        </button>
        <button className="cf-action is-out" type="button" onClick={() => openCreate('chi')} disabled={!data}>
          <span className="cf-action-icon"><ArrowOut /></span>
          <span><b>Tạo phiếu chi tiền</b><small>Ghi nhận khoản tiền ra</small></span>
          <span className="cf-action-plus" aria-hidden="true">+</span>
        </button>
      </div>

      {notice ? <p className="cf-notice" role="status">{notice}</p> : null}

      {!data ? (
        <p className="cf-notice">{loadError || 'Đang tải phiếu...'}</p>
      ) : (
        <>
          <DateRangeFilter range={range} onChange={(next) => { setRange(next); setPage(1); }} count={shown.length} />
          {!vouchers.length ? (
            <div className="cf-empty">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21Z" /><path d="M9.5 8h5M9.5 12h5M9.5 16h3" /></svg>
              <strong>Chưa có phiếu thu chi</strong>
              <span>Bấm &quot;Tạo phiếu thu tiền&quot; hoặc &quot;Tạo phiếu chi tiền&quot; để lập phiếu đầu tiên.</span>
            </div>
          ) : !shown.length ? (
            <div className="cf-empty"><strong>Không có phiếu nào trong khoảng ngày này</strong><span>Chọn khoảng ngày khác để xem.</span></div>
          ) : (
            <div className="cf-table-wrap">
              <table className="cf-table">
                <thead>
                  <tr>
                    <th>Số phiếu</th><th>Ngày</th><th>Khách hàng</th><th>Đơn hàng</th><th>Phương thức</th><th>Diễn giải</th>
                    <th className="cf-money">Số tiền</th><th><span className="cf-sr">Thao tác</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((item) => {
                    const edit = editInfo(item);
                    return (
                    <tr key={item.id}>
                      <td><b>{item.code}</b></td>
                      <td>{formatDay(item.createdAt)}</td>
                      <td><b>{item.customerName}</b>{item.phone ? <small>{item.phone}</small> : null}</td>
                      <td>{item.orderCode || '—'}</td>
                      <td>{item.paymentMethod}</td>
                      <td className="cf-note">{item.description || '—'}</td>
                      <td className={`cf-money cf-strong ${item.kind === 'chi' ? 'is-out' : 'is-in'}`}>{item.kind === 'chi' ? '−' : '+'}{formatMoney(item.amount)} đ</td>
                      <td>
                        <div className="cf-row-buttons">
                          <button type="button" className="cf-detail-button" onClick={() => showDetail(item)} aria-label={`Xem chi tiết phiếu ${item.code}`}>
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" /><circle cx="12" cy="12" r="3" /></svg>Chi tiết
                          </button>
                          {edit.can ? (
                            <button
                              type="button"
                              className="cf-edit-button"
                              onClick={() => openEdit(item)}
                              aria-label={`Sửa phiếu ${item.code}${edit.left !== null ? `, ${formatLeft(edit.left).toLowerCase()} để sửa` : ''}`}
                              title={edit.left !== null ? `Sửa phiếu · ${formatLeft(edit.left)} để sửa` : 'Sửa phiếu'}
                            >
                              <Icon name="pencil" size={16} />
                              {edit.left !== null ? <span>{formatLeft(edit.left)}</span> : null}
                            </button>
                          ) : null}
                          {data.canDelete ? (
                            <button type="button" className="cf-delete-button" onClick={() => remove(item)} aria-label={`Xóa phiếu ${item.code}`} title="Xóa phiếu">
                              <Icon name="trash" size={16} />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {pageCount > 1 ? (
            <nav className="cx-pagination" aria-label="Chuyển trang danh sách phiếu">
              <button type="button" className="ghost-btn users-save" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>← Trước</button>
              <span aria-live="polite">Trang {currentPage} / {pageCount}</span>
              <button type="button" className="ghost-btn users-save" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>Sau →</button>
            </nav>
          ) : null}
        </>
      )}

      <dialog ref={dialog} className={`cf-dialog${isOut ? ' is-out' : ''}`} aria-labelledby="cf-form-title" {...backdropClose} onCancel={(event) => { if (isDirty) event.preventDefault(); }}>
        <form ref={formRef} noValidate onSubmit={submit}>
          <div className="cf-dialog-head">
            <span className="cf-action-icon">{isOut ? <ArrowOut /> : <ArrowIn />}</span>
            <div>
              <h2 id="cf-form-title">{editing ? `Sửa phiếu ${editing.code}` : isOut ? 'Tạo phiếu chi tiền' : 'Tạo phiếu thu tiền'}</h2>
              <p>{isOut ? 'Ghi nhận khoản tiền ra' : 'Ghi nhận khoản tiền vào'}</p>
              {editingLeft !== null ? <p className="cf-edit-left">{editingLeft > 0 ? `${formatLeft(editingLeft)} để sửa phiếu này` : 'Đã hết thời hạn 12 giờ để sửa phiếu này'}</p> : null}
            </div>
            <button className="cf-dialog-close" type="button" onClick={() => dialog.current?.close()} aria-label="Đóng">×</button>
          </div>

          <div className="cf-fields">
            <label className="cf-field is-wide">
              <span>Tên khách hàng <em>*</em></span>
              <CustomerSuggest
                value={form.customerName}
                onChange={set('customerName')}
                // Picking an ERP customer fills in their phone and address; fields ERP leaves empty keep what was typed.
                onPick={(customer) => setForm((current) => ({
                  ...current,
                  customerName: customer.name,
                  phone: customer.phone || current.phone,
                  address: customer.address || current.address,
                }))}
              />
            </label>
            <label className="cf-field is-wide"><span>Địa chỉ <em>*</em></span><input name="address" maxLength={250} autoComplete="off" value={form.address} onChange={(event) => set('address')(event.target.value)} /></label>
            <label className="cf-field"><span>Số điện thoại <em>*</em></span><input name="phone" type="tel" inputMode="tel" maxLength={20} autoComplete="off" value={form.phone} onChange={(event) => set('phone')(event.target.value)} /></label>
            <label className="cf-field"><span>{isOut ? 'Chi tiền theo đơn hàng' : <>Thu tiền theo đơn hàng <em>*</em></>}</span><input name="orderCode" maxLength={60} placeholder="Mã đơn hàng" autoComplete="off" value={form.orderCode} onChange={(event) => set('orderCode')(event.target.value)} /></label>
            <label className="cf-field">
              <span>{isOut ? 'Số tiền chi' : 'Số tiền thu'} <em>*</em></span>
              <span className="cf-amount">
                <input
                  name="amount"
                  inputMode="numeric"
                  placeholder="0"
                  autoComplete="off"
                  value={form.amount}
                  onChange={(event) => {
                    // Shown as 1.000.000 while typing.
                    const digits = event.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
                    set('amount')(digits ? Number(digits).toLocaleString('vi-VN') : '');
                  }}
                />
                <span>đ</span>
              </span>
            </label>
            <fieldset className="cf-field cf-methods">
              <legend>Phương thức thanh toán <em>*</em></legend>
              <div className="cf-method-options">
                {(data?.paymentMethods ?? []).map((method) => (
                  <label key={method} className={`cf-method${method === 'Chuyển khoản' ? ' is-bank' : ''}`}>
                    <input type="radio" name="paymentMethod" value={method} checked={form.paymentMethod === method} onChange={() => setForm((current) => ({ ...current, paymentMethod: method, sourceAccount: '', targetAccount: '', companyBankAccount: '' }))} />
                    <span>{method}</span>
                    <svg className="cf-method-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                  </label>
                ))}
              </div>
            </fieldset>
            {isTransfer ? (
            <>
            <div className="cf-field">
              <span id="cf-source-label">Tài khoản ghi có</span>
              <AccountPicker accounts={pickers.source} value={form.sourceAccount} onChange={set('sourceAccount')} placeholder="Chọn tài khoản ghi có" labelId="cf-source-label" />
            </div>
            <div className="cf-field">
              <span id="cf-target-label">Tài khoản ghi nợ</span>
              <AccountPicker accounts={pickers.target} value={form.targetAccount} onChange={set('targetAccount')} placeholder="Chọn tài khoản ghi nợ" labelId="cf-target-label" alignRight />
            </div>
            <div className="cf-field is-wide">
              <span><span id="cf-company-label">Tài khoản ngân hàng Công ty</span> <em>*</em></span>
              <AccountPicker accounts={pickers.company} value={form.companyBankAccount} onChange={set('companyBankAccount')} placeholder="Chọn tài khoản ngân hàng Công ty" labelId="cf-company-label" />
            </div>
            </>
            ) : form.paymentMethod ? (
            <div className="cf-field is-wide">
              <span id="cf-cash-label">Tài khoản tiền mặt</span>
              <AccountPicker accounts={pickers.cash} value={form[cashField]} onChange={set(cashField)} placeholder="Chọn tài khoản tiền mặt" labelId="cf-cash-label" />
            </div>
            ) : null}
            <label className="cf-field is-wide"><span>Diễn giải <em>*</em></span><textarea name="description" maxLength={1000} placeholder={isOut ? 'Nội dung chi tiền' : 'Nội dung thu tiền'} value={form.description} onChange={(event) => set('description')(event.target.value)} /></label>
          </div>

          {formError ? <p className="cf-error" role="alert">{formError}</p> : null}
          <div className="cf-dialog-actions">
            <button className="cf-cancel" type="button" onClick={() => dialog.current?.close()}>Hủy</button>
            <button className="cf-save" type="submit" disabled={saving}>{saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : isOut ? 'Lưu phiếu chi' : 'Lưu phiếu thu'}</button>
          </div>
        </form>
      </dialog>

      <dialog ref={detailDialog} className={`cf-dialog cf-detail${detail?.kind === 'chi' ? ' is-out' : ''}`} aria-labelledby="cf-detail-title" {...backdropClose}>
        {detail ? (
          <div className="cf-detail-body">
            <div className="cf-detail-head">
              <div>
                <span className="cf-detail-kind">{detail.kind === 'chi' ? 'Phiếu chi tiền' : 'Phiếu thu tiền'}</span>
                <h2 id="cf-detail-title">{detail.code}</h2>
                <p>
                  {new Date(detail.createdAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })}
                  {detail.createdBy ? ` · Người lập: ${detail.createdBy}` : ''}
                </p>
              </div>
              <button type="button" className="cf-dialog-close" onClick={() => detailDialog.current?.close()} aria-label="Đóng">×</button>
            </div>
            <div className="cf-detail-amount">
              <span>{detail.kind === 'chi' ? 'Số tiền chi' : 'Số tiền thu'}</span>
              <b>{detail.kind === 'chi' ? '−' : '+'}{formatMoney(detail.amount)} đ</b>
              <em>{detail.paymentMethod}</em>
            </div>
            <dl className="cf-detail-grid">
              {([
                ['Tên khách hàng', detail.customerName, true],
                ['Địa chỉ', detail.address, true],
                ['Số điện thoại', detail.phone, false],
                [detail.kind === 'chi' ? 'Chi tiền theo đơn hàng' : 'Thu tiền theo đơn hàng', detail.orderCode, false],
                ['Tài khoản ghi có', detail.sourceAccount, true],
                ['Tài khoản ghi nợ', detail.targetAccount, true],
                ['Tài khoản ngân hàng Công ty', detail.companyBankAccount, true],
                ['Diễn giải', detail.description, true],
              ] as const).map(([label, value, wide]) => (
                <div key={label} className={`cf-detail-item${wide ? ' is-wide' : ''}`}><dt>{label}</dt><dd>{value || '—'}</dd></div>
              ))}
            </dl>
            <div className="cf-dialog-actions"><button type="button" className="cf-save" onClick={() => detailDialog.current?.close()}>Đóng</button></div>
          </div>
        ) : null}
      </dialog>
    </main>
  );
}
