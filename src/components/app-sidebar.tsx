'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Icon, type IconName } from '@/components/icons';
import { useNotifications } from '@/components/notification-bell';
import UserAvatar from '@/components/user-avatar';
import { setSidebarCollapsed, useSidebarCollapsed } from '@/lib/sidebar-collapse';

export type SidebarUser = {
  name: string;
  role: 'CEO' | 'MANAGER' | 'SALE' | 'CHIEF_ACCOUNTANT' | 'ACCOUNTANT';
  roleLabel: string;
  avatar?: string | null;
};

type NavChild = { href: string; label: string };
// `match` lists extra path prefixes that should also light this item up.
type NavItem = { href: string; label: string; icon: IconName; children?: NavChild[]; match?: string[] };
type NavSection = { title: string; items: NavItem[] };

const CASH_FLOW_SECTION: NavSection = {
  title: 'Dòng tiền',
  items: [
    { href: '/cash-flow', label: 'Phiếu thu chi', icon: 'receipt' },
    { href: '/cash-flow-report', label: 'Báo cáo thu/chi', icon: 'barChart' },
    { href: '/cash-flow-daily', label: 'Thống kê tiền theo ngày', icon: 'calendar' },
  ],
};

const AI_SECTION: NavSection = {
  title: 'Trợ lý AI',
  items: [
    { href: '/ai-brain', label: 'Trí tuệ AI', icon: 'sparkles' },
    { href: '/ai-chat', label: 'Trò chuyện AI', icon: 'message' },
    { href: '/ai-workflow', label: 'Luồng tự động', icon: 'workflow' },
  ],
};

// Sale and Kế toán viên only get these pages; src/lib/sale-access.ts keeps them out of every other page.
const DASHBOARD_SECTION: NavSection = { title: 'Tổng quan', items: [{ href: '/', label: 'Dashboard điều hành', icon: 'dashboard' }] };

const SALE_SECTIONS: NavSection[] = [
  DASHBOARD_SECTION,
  { title: 'Khách hàng', items: [{ href: '/customers', label: 'Danh sách khách hàng', icon: 'users' }] },
  CASH_FLOW_SECTION,
  AI_SECTION,
];

// Kế toán trưởng: dashboard, cash flow and AI.
const CHIEF_ACCOUNTANT_SECTIONS: NavSection[] = [DASHBOARD_SECTION, CASH_FLOW_SECTION, AI_SECTION];

const MANAGEMENT_SECTIONS: NavSection[] = [
  {
    title: 'Tổng quan',
    items: [
      { href: '/', label: 'Dashboard điều hành', icon: 'dashboard' },
      { href: '/admin/users', label: 'Quản lý người dùng', icon: 'users' },
      { href: '/admin/zalo', label: 'Thông báo Zalo', icon: 'bell' },
    ],
  },
  {
    title: 'Vận hành',
    items: [
      { href: '/plan', label: 'Bảng giao kế hoạch', icon: 'clipboard' },
    ],
  },
  {
    title: 'Khách hàng',
    items: [
      { href: '/customers', label: 'Danh sách khách hàng', icon: 'users', match: ['/suppliers'] },
      { href: '/my-customers', label: 'Tiến độ sale', icon: 'chart' },
      { href: '/customer-history', label: 'Lịch sử chăm khách', icon: 'clock' },
    ],
  },
  CASH_FLOW_SECTION,
  {
    title: 'Báo cáo',
    items: [
      { href: '/reports', label: 'Báo cáo', icon: 'fileText', match: ['/sales-reports', '/sales-plan', '/customer-analysis', '/product-analysis', '/daily-reports', '/attendance'] },
    ],
  },
  AI_SECTION,
];

export function getNavSections(role: SidebarUser['role'] | undefined): NavSection[] {
  if (role === 'SALE' || role === 'ACCOUNTANT') return SALE_SECTIONS;
  if (role === 'CHIEF_ACCOUNTANT') return CHIEF_ACCOUNTANT_SECTIONS;
  return MANAGEMENT_SECTIONS;
}

function isPathActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppSidebar({ user }: { user: SidebarUser | null }) {
  const pathname = usePathname();
  const notifications = useNotifications();
  const searchParams = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const collapsed = useSidebarCollapsed();
  const sections = getNavSections(user?.role);

  const isChildActive = (child: NavChild) => {
    const [path, query] = child.href.split('?');
    if (!isPathActive(pathname, path)) return false;
    if (!query) return true;
    const [key, value] = query.split('=');
    return (searchParams.get(key) || 'fabric-q4') === value;
  };

  return (
    <aside className={`sidebar${menuOpen ? ' open' : ''}`}>
      <div className="sidebar-head">
        {/* Only visible on narrow screens, where the nav collapses into a drawer. */}
        <button type="button" className="sidebar-toggle" onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen} aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'}>
          <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
        </button>
        <Link href="/" className="brand-box" aria-label="GUSA – về trang chủ" onClick={() => setMenuOpen(false)}>
          <Image src="/gusa-logo.png" alt="" width={38} height={38} className="brand-mark" />
          <div>
            <p className="eyebrow">Hệ thống quản trị</p>
            <h1>GUSA</h1>
          </div>
        </Link>
      </div>

      {/* On narrow screens the panel is a drawer; the backdrop beside it closes it. */}
      <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      <div className="sidebar-panel">
        <nav className="nav" onClick={(event) => { if ((event.target as HTMLElement).closest('a')) setMenuOpen(false); }}>
          {sections.map((section) => (
            <div key={section.title} className="nav-section">
              <span className="nav-title">{section.title}</span>
              {section.items.map((item) => {
                const active = [item.href, ...(item.match ?? [])].some((href) => isPathActive(pathname, href));
                const unread = notifications?.unreadFor([item.href, ...(item.match ?? [])]) ?? 0;
                const link = (
                  <>
                    <span className="nav-icon"><Icon name={item.icon} /></span>
                    <span className="nav-label">{item.label}</span>
                    {unread ? <span className="nav-badge" aria-label={`${unread} thông báo mới`}>{unread > 9 ? '9+' : unread}</span> : null}
                  </>
                );

                if (!item.children) {
                  return (
                    <Link key={item.href} href={item.href} className={`nav-item${active ? ' active' : ''}`} title={item.label}>
                      {link}
                    </Link>
                  );
                }

                return (
                  <details key={item.href} className="nav-group" open={active || undefined}>
                    <summary className={`nav-item nav-summary${active ? ' active' : ''}`} title={item.label}>{link}</summary>
                    <div className="nav-submenu">
                      {item.children.map((child) => (
                        <Link key={child.href} href={child.href} className={`nav-submenu-item${isChildActive(child) ? ' active' : ''}`}>
                          {child.label}
                        </Link>
                      ))}
                    </div>
                  </details>
                );
              })}
            </div>
          ))}
        </nav>

        {user ? (
          <div className="sidebar-user">
            <UserAvatar name={user.name} avatar={user.avatar ?? null} className="sidebar-user-avatar" />
            <div className="sidebar-user-info">
              <strong>{user.name}</strong>
              <small>{user.roleLabel}</small>
            </div>
            <form action="/api/logout" method="POST">
              <button type="submit" className="sidebar-logout" title="Đăng xuất" aria-label="Đăng xuất">
                <Icon name="logOut" size={16} />
              </button>
            </form>
          </div>
        ) : null}

        {/* Desktop only: the same switch as the grid button in the header. */}
        <button type="button" className="sidebar-collapse" onClick={() => setSidebarCollapsed(!collapsed)} title={collapsed ? 'Mở rộng' : 'Thu gọn'} aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}>
          <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={18} />
          <span className="nav-label">Thu gọn</span>
        </button>
      </div>
    </aside>
  );
}
