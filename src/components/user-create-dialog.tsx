'use client';

import { useRef, useState } from 'react';
import { Icon } from '@/components/icons';

type Option = { value: string; label: string };

// "Thêm mới" button plus the dialog holding the create-user form; closes once the server action finishes.
export default function UserCreateDialog({ action, roles, categories }: { action: (formData: FormData) => Promise<void>; roles: Option[]; categories: string[] }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);

  const close = () => {
    formRef.current?.reset();
    dialogRef.current?.close();
  };

  const submit = async (formData: FormData) => {
    setPending(true);
    try {
      await action(formData);
      close();
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <button type="button" className="ul-add" onClick={() => dialogRef.current?.showModal()}>
        <Icon name="plus" size={16} /> Thêm mới
      </button>

      <dialog ref={dialogRef} className="ul-dialog" aria-labelledby="ul-dialog-title" onClose={() => formRef.current?.reset()}>
        {/* autoComplete off: the browser must not drop the signed-in user's own email and password in here. */}
        <form ref={formRef} action={submit} autoComplete="off">
          <header className="ul-dialog-head">
            <h2 id="ul-dialog-title">Thêm người dùng</h2>
            <button type="button" className="ul-dialog-x" onClick={close} aria-label="Đóng"><Icon name="close" size={18} /></button>
          </header>

          <div className="ul-dialog-body">
            <label className="ul-field">
              <span>Họ tên <em>*</em></span>
              <input name="name" type="text" placeholder="Nguyễn Văn B" autoComplete="off" required />
            </label>
            <label className="ul-field">
              <span>Email <em>*</em></span>
              <input name="email" type="email" placeholder="user@gusa.io" autoComplete="off" required />
            </label>
            <label className="ul-field">
              <span>Mật khẩu <em>*</em></span>
              <input name="password" type="password" placeholder="Nhập mật khẩu" autoComplete="new-password" required />
            </label>
            <div className="ul-field-row">
              <label className="ul-field">
                <span>Vai trò</span>
                <select name="role" defaultValue="SALE">
                  {roles.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="ul-field">
                <span>Phân loại</span>
                <select name="category" defaultValue="Chưa phân loại">
                  {categories.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            </div>
            <p className="ul-hint">Email đã tồn tại sẽ được cập nhật thông tin.</p>
          </div>

          <footer className="ul-dialog-foot">
            <button type="button" className="ul-btn" onClick={close}>Hủy</button>
            <button type="submit" className="ul-btn ul-btn-primary" disabled={pending}>{pending ? 'Đang lưu...' : 'Lưu'}</button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
