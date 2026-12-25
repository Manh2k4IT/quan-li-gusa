'use client';

import { useRef, useState } from 'react';
import { backdropClose } from '@/components/cash-flow/shared';
import { SOURCE_ACCOUNTS, isCashAccount } from '@/lib/cash-vouchers';

type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  category: string;
  // null: follows the person's Phân loại, whose accounts are in `defaults`.
  accounts: string[] | null;
  defaults: string[];
};

const ROLE_NAMES: Record<string, string> = { MANAGER: 'Quản lý', SALE: 'Sale', CHIEF_ACCOUNTANT: 'Kế toán trưởng', ACCOUNTANT: 'Kế toán viên' };
const GROUPS = [
  { title: 'Tiền mặt', accounts: SOURCE_ACCOUNTS.filter((account) => isCashAccount(account.code)) },
  { title: 'Ngân hàng', accounts: SOURCE_ACCOUNTS.filter((account) => !isCashAccount(account.code)) },
];
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const sameAccounts = (first: string[] | null, second: string[] | null) => (first && second
  ? first.length === second.length && first.every((code) => second.includes(code))
  : first === second);

const Shield = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z" /><path d="m9 12 2 2 4-4" /></svg>;

// The "Phân quyền" button of Phiếu thu chi and its dialog: which cash and bank accounts each person uses and sees.
// Rendered for the CEO only; the API checks again.
export default function PermissionsButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  // Unsaved choices per person, kept while moving between people.
  const [drafts, setDrafts] = useState<Record<string, string[] | null>>({});
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const open = async () => {
    setMessage(null);
    dialog.current?.showModal();
    try {
      const response = await fetch('/api/cash-vouchers/permissions', { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message);
      const loaded = payload.people as Person[];
      setPeople(loaded);
      setSelectedId((current) => (loaded.some((person) => person.id === current) ? current : loaded[0]?.id ?? ''));
    } catch (problem) {
      setMessage({ error: true, text: (problem instanceof Error && problem.message) || 'Không tải được danh sách người dùng.' });
    }
  };

  const chosen = (person: Person) => (person.id in drafts ? drafts[person.id] : person.accounts);
  const codesOf = (person: Person) => chosen(person) ?? person.defaults;
  const isChanged = (person: Person) => !sameAccounts(chosen(person), person.accounts);
  const changed = (people ?? []).filter(isChanged);
  const selected = people?.find((person) => person.id === selectedId);
  const needle = normalize(query.trim());
  const shown = (people ?? []).filter((person) => normalize(`${person.name} ${person.email} ${person.category}`).includes(needle));

  const choose = (person: Person, accounts: string[] | null) => {
    setMessage(null);
    setDrafts((current) => ({ ...current, [person.id]: accounts }));
  };
  const setCodes = (person: Person, codes: string[], on: boolean) => {
    const rest = codesOf(person).filter((code) => !codes.includes(code));
    choose(person, on ? [...rest, ...codes] : rest);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch('/api/cash-vouchers/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes: changed.map((person) => ({ userId: person.id, accounts: chosen(person) })) }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message);
      setPeople(payload.people);
      setDrafts({});
      setMessage({ error: false, text: `Đã lưu phân quyền cho ${changed.length} người. Họ tải lại trang là thấy thay đổi.` });
    } catch (problem) {
      setMessage({ error: true, text: (problem instanceof Error && problem.message) || 'Không lưu được phân quyền.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button type="button" className="cf-perm-open" onClick={open}><Shield />Phân quyền</button>

      <dialog ref={dialog} className="cf-dialog cf-perm" aria-labelledby="cf-perm-title" {...backdropClose}>
        <form onSubmit={save}>
          <div className="cf-dialog-head">
            <span className="cf-action-icon"><Shield /></span>
            <div>
              <h2 id="cf-perm-title">Phân quyền tài khoản</h2>
              <p>Mỗi người dùng được và xem được phiếu của các tài khoản đã chọn, kể cả phiếu do người khác lập.</p>
            </div>
            <button className="cf-dialog-close" type="button" onClick={() => dialog.current?.close()} aria-label="Đóng">×</button>
          </div>

          {people && selected ? (
            <div className="cf-perm-body">
              <div className="cf-perm-people">
                <input type="search" placeholder="Tìm người dùng..." aria-label="Tìm người dùng" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} />
                <div className="cf-perm-list">
                  {shown.map((person) => (
                    <button key={person.id} type="button" className={person.id === selectedId ? 'is-active' : ''} aria-pressed={person.id === selectedId} onClick={() => setSelectedId(person.id)}>
                      <b>{person.name}{isChanged(person) ? <i>Chưa lưu</i> : null}</b>
                      <small>{ROLE_NAMES[person.role] ?? person.role} · {person.category}</small>
                      <small>{chosen(person) ? `${codesOf(person).length} tài khoản` : 'Theo phân loại'}</small>
                    </button>
                  ))}
                  {!shown.length ? <p className="cf-picker-none">Không tìm thấy người dùng.</p> : null}
                </div>
              </div>

              <div className="cf-perm-accounts">
                <div className="cf-perm-who">
                  <div>
                    <b>{selected.name}</b>
                    <small>{chosen(selected) ? 'Chỉ dùng và xem các tài khoản được chọn dưới đây.' : `Đang theo phân loại “${selected.category}”. Chọn hoặc bỏ chọn để phân quyền riêng.`}</small>
                  </div>
                  {chosen(selected) ? <button type="button" onClick={() => choose(selected, null)}>Đặt lại theo phân loại</button> : null}
                </div>
                {GROUPS.map((group) => {
                  const codes = group.accounts.map((account) => account.code);
                  const all = codes.every((code) => codesOf(selected).includes(code));
                  return (
                    <div key={group.title} className="cf-perm-group" role="group" aria-label={group.title}>
                      <div className="cf-perm-group-head">
                        <span>{group.title}</span>
                        <button type="button" className="cf-perm-all" onClick={() => setCodes(selected, codes, !all)} aria-label={`${all ? 'Bỏ chọn' : 'Chọn'} tất cả ${group.title.toLowerCase()}`}>{all ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</button>
                      </div>
                      {group.accounts.map((account) => {
                        const sharers = people.filter((person) => person.id !== selected.id && codesOf(person).includes(account.code)).map((person) => person.name);
                        return (
                          <label key={account.code} className="cf-perm-account">
                            <input type="checkbox" checked={codesOf(selected).includes(account.code)} onChange={(event) => setCodes(selected, [account.code], event.target.checked)} />
                            <span className="cf-code">{account.code}</span>
                            <span>
                              <b>{account.name}</b>
                              {sharers.length ? <small title={sharers.join(', ')}>Dùng chung: {sharers.slice(0, 3).join(', ')}{sharers.length > 3 ? ` và ${sharers.length - 3} người khác` : ''}</small> : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : message ? null : <p className="cf-picker-none">{people ? 'Chưa có người dùng nào để phân quyền.' : 'Đang tải danh sách người dùng...'}</p>}

          {message ? <p className={message.error ? 'cf-error' : 'cf-perm-saved'} role={message.error ? 'alert' : 'status'}>{message.text}</p> : null}
          <div className="cf-dialog-actions">
            <button className="cf-cancel" type="button" onClick={() => dialog.current?.close()}>Đóng</button>
            <button className="cf-save" type="submit" disabled={saving || !changed.length}>{saving ? 'Đang lưu...' : changed.length ? `Lưu (${changed.length} người)` : 'Lưu'}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
