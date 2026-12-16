import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { searchVoucherCustomers } from '@/lib/voucher-customers';

// Customer suggestions for the voucher form, read from ERP.
export async function GET(request: Request) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const query = (new URL(request.url).searchParams.get('q') ?? '').slice(0, 100);
  try {
    const customers = await searchVoucherCustomers(query);
    return NextResponse.json({ customers }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Voucher customer search error:', error);
    return NextResponse.json({ message: 'Không tải được danh sách khách hàng từ ERP.' }, { status: 502 });
  }
}
