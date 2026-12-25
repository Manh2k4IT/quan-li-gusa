import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { browseVoucherCustomers, searchVoucherCustomers } from '@/lib/voucher-customers';

// Customer and supplier suggestions for the voucher form, read from ERP.
export async function GET(request: Request) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const query = (params.get('q') ?? '').slice(0, 100);
  try {
    if (params.has('browse')) {
      const offset = Math.max(0, Math.trunc(Number(params.get('offset'))) || 0);
      return NextResponse.json(await browseVoucherCustomers(query, offset), { headers: { 'Cache-Control': 'no-store' } });
    }
    const customers = await searchVoucherCustomers(query, params.get('kind') === 'chi' ? 'supplier' : 'customer');
    return NextResponse.json({ customers }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Voucher customer search error:', error);
    return NextResponse.json({ message: 'Không tải được danh sách khách hàng từ ERP.' }, { status: 502 });
  }
}
