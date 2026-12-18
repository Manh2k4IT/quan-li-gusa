'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getNavSections, type SidebarUser } from '@/components/app-sidebar';
import GreetingTicker from '@/components/greeting-ticker';
import { Icon } from '@/components/icons';
import NotificationBell from '@/components/notification-bell';
import { OPEN_MISSION_EVENT } from '@/components/mission-popup';
import UserAvatar from '@/components/user-avatar';
import { setSidebarCollapsed, useSidebarCollapsed, useSidebarCollapsedClass } from '@/lib/sidebar-collapse';

type PageLink = { href: string; label: string; section: string };

// Two letters from the last two words of the name, e.g. "Văn Tâm" -> "VT".
function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.slice(-2).map((word) => word.charAt(0)).join('').toUpperCase() || '?';
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onEvent = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('mousedown', onEvent);
    document.addEventListener('keydown', onEvent);
    return () => {
      document.removeEventListener('mousedown', onEvent);
      document.removeEventListener('keydown', onEvent);
    };
  }, [open, close]);
  return ref;
}

function PageSearch({ pages }: { pages: PageLink[] }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const ref = useOutsideClose(open, () => setOpen(false));

  const results = useMemo(() => {
    const needle = fold(query.trim());
    if (!needle) return pages.slice(0, 8);
    return pages.filter((page) => fold(`${page.label} ${page.section}`).includes(needle)).slice(0, 8);
  }, [pages, query]);

  const go = (page: PageLink | undefined) => {
    if (!page) return;
    setOpen(false);
    setQuery('');
    router.push(page.href);
  };

  return (
    <div className="app-header-search" ref={ref}>
      <Icon name="search" size={17} />
      <input
        type="search"
        value={query}
        placeholder="Nhập từ khóa tìm kiếm"
        aria-label="Tìm trang"
        onFocus={() => setOpen(true)}
        onChange={(event) => { setQuery(event.target.value); setCursor(0); setOpen(true); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((value) => Math.min(value + 1, results.length - 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((value) => Math.max(value - 1, 0)); }
          if (event.key === 'Enter') { event.preventDefault(); go(results[cursor]); }
        }}
      />
      {open ? (
        <ul className="app-header-results" role="listbox">
          {results.length ? results.map((page, index) => (
            <li key={page.href} role="option" aria-selected={index === cursor}>
              <button type="button" className={index === cursor ? 'is-active' : undefined} onMouseEnter={() => setCursor(index)} onClick={() => go(page)}>
                <span>{page.label}</span>
                <small>{page.section}</small>
              </button>
            </li>
          )) : <li className="app-header-empty">Không tìm thấy trang phù hợp</li>}
        </ul>
      ) : null}
    </div>
  );
}

function AccountMenu({ user }: { user: SidebarUser }) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));

  return (
    <div className="app-header-account" ref={ref}>
      <button type="button" className="app-header-avatar" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={`Tài khoản ${user.name}`} title={user.name}>
        {user.avatar ? <UserAvatar name={user.name} avatar={user.avatar} className="app-header-avatar-img" /> : initials(user.name)}
      </button>
      {open ? (
        <div className="app-header-menu" role="menu">
          <div className="app-header-menu-head">
            <strong>{user.name}</strong>
            <small>{user.roleLabel}</small>
          </div>
          <form action="/api/logout" method="POST">
            <button type="submit" role="menuitem"><Icon name="logOut" size={16} /> Đăng xuất</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

export default function AppHeader({ user }: { user: SidebarUser }) {
  const collapsed = useSidebarCollapsed();
  useSidebarCollapsedClass(collapsed);
  const toggle = () => setSidebarCollapsed(!collapsed);

  const pages = useMemo<PageLink[]>(() => {
    const seen = new Set<string>();
    return getNavSections(user.role).flatMap((section) => section.items.flatMap((item) => [
      { href: item.href, label: item.label, section: section.title },
      ...(item.children ?? []).map((child) => ({ href: child.href, label: `${item.label} · ${child.label}`, section: section.title })),
    ])).filter((page) => (seen.has(page.href) ? false : (seen.add(page.href), true)));
  }, [user.role]);

  return (
    <header className="app-header">
      <button type="button" className="app-header-icon app-header-grid" onClick={toggle} aria-pressed={collapsed} aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'} title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}>
        <Icon name="grid" size={20} />
      </button>
      <Link href="/" className="app-header-brand" aria-label="GUSA – về trang chủ">
        <Image src="/gusa-logo.png" alt="" width={36} height={36} className="app-header-logo" priority />
      </Link>
      <span className="app-header-company">Hệ thống quản trị</span>
      <div className="app-header-pill"><GreetingTicker name={user.name} /></div>

      <div className="app-header-tools">
        <PageSearch pages={pages} />
        {user.role === 'CEO' || user.role === 'MANAGER' ? (
          <Link href="/admin/users" className="app-header-icon" aria-label="Quản lý người dùng" title="Quản lý người dùng">
            <Icon name="settings" size={21} />
          </Link>
        ) : null}
        <NotificationBell inline />
        <button type="button" className="app-header-icon" onClick={() => window.dispatchEvent(new Event(OPEN_MISSION_EVENT))} aria-label="Giới thiệu GUSA" title="Giới thiệu GUSA">
          <Icon name="help" size={21} />
        </button>
        <AccountMenu user={user} />
      </div>
    </header>
  );
}
