'use client';

import { useRef, useState } from 'react';
import { Icon } from '@/components/icons';

type Option = { value: string; label: string };
type EditableUser = { id: string; name: string; email: string; role: string; category: string };

// Pencil button plus a dialog to edit an existing account's name, email, password, role and category.
export default function UserEditDialog({
  user,
  action,
  roles,
  categories,
}: {
  user: EditableUser;
  action: (formData: FormData) => Promise<{ error?: string } | void>;
  roles: Option[];
  categories: string[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const open = () => {
    formRef.current?.reset();
    setError('');
    dialogRef.current?.showModal();
  };

  const submit = async (formData: FormData) => {
    setPending(true);
    setError('');
    try {
      const result = await action(formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      dialogRef.current?.close();
    } finally {
      setPending(false);
    }
  };

  const titleId = `ul-edit-title-${user.id}`;

  return (
    <>
      <button type="button" className="ul-icon-btn ul-edit-btn" onClick={open} aria-label={`Sửa người dùng ${user.name}`} title="Sửa thông tin">
        <Icon name="pencil" size={16} />
      </button>

      <dialog ref={dialogRef} className="ul-dialog" aria-labelledby={titleId}>
        {/* key: after a save the row re-renders with new values, so the form rebuilds with them as defaults. */}
        <form key={`${user.name}|${user.email}|${user.role}|${user.category}`} ref={formRef} action={submit} autoComplete="off">
          <input type="hidden" name="userId" value={user.id} />
          <header className="ul-dialog-head">
            <h2 id={titleId}>Sửa người dùng</h2>
            <button type="button" className="ul-dialog-x" onClick={() => dialogRef.current?.close()} aria-label="Đóng"><Icon name="close" size={18} /></button>
          </header>

          <div className="ul-dialog-body">
            <label className="ul-field">
              <span>Họ tên <em>*</em></span>
              <input name="name" type="text" defaultValue={user.name} autoComplete="off" required />
            </label>
            <label className="ul-field">
              <span>Email <em>*</em></span>
              <input name="email" type="email" defaultValue={user.email} autoComplete="off" required />
            </label>
            <label className="ul-field">
              <span>Mật khẩu mới</span>
              <input name="password" type="password" placeholder="Để trống nếu giữ nguyên" autoComplete="new-password" />
            </label>
            <div className="ul-field-row">
              <label className="ul-field">
                <span>Vai trò</span>
                <select name="role" defaultValue={user.role}>
                  {roles.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="ul-field">
                <span>Phân loại</span>
                <select name="category" defaultValue={user.category || 'Chưa phân loại'}>
                  {categories.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            </div>
            {error ? <p className="ul-error" role="alert">{error}</p> : null}
          </div>

          <footer className="ul-dialog-foot">
            <button type="button" className="ul-btn" onClick={() => dialogRef.current?.close()}>Hủy</button>
            <button type="submit" className="ul-btn ul-btn-primary" disabled={pending}>{pending ? 'Đang lưu...' : 'Lưu'}</button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
