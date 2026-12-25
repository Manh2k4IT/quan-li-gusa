import Link from 'next/link';

// Switches between the customer list and the supplier list.
export default function DirectoryToggle({ active }: { active: 'customers' | 'suppliers' }) {
  return (
    <nav className="cx-view-toggle" aria-label="Chọn danh sách">
      <Link href="/customers" className={active === 'customers' ? 'active' : ''} aria-current={active === 'customers' ? 'page' : undefined}>Khách hàng</Link>
      <Link href="/suppliers" className={active === 'suppliers' ? 'active' : ''} aria-current={active === 'suppliers' ? 'page' : undefined}>Nhà cung cấp</Link>
    </nav>
  );
}
