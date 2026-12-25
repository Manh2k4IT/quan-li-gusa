import { NextResponse } from 'next/server';
import { getErpFabricMonthlyComparison, getErpFabricProgress } from '@/lib/erp';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year')) || new Date().getFullYear();
  const month = Number(searchParams.get('month')) || new Date().getMonth() + 1;
  const progressOnly = searchParams.get('progressOnly') === '1';
  const comparisonOnly = searchParams.get('comparisonOnly') === '1';
  const warehouse = searchParams.get('warehouse') || 'Kho vải Quận 4 - CTTGVN';
  const fromDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const toDate = `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;

  try {
    const progress = comparisonOnly ? [] : await getErpFabricProgress(fromDate, toDate, warehouse);
    const comparison = progressOnly ? [] : await getErpFabricMonthlyComparison(year, warehouse);
    return NextResponse.json({ year, month, progress, comparison });
  } catch (error) {
    console.error('ERP fabric progress error:', error);
    return NextResponse.json({ year, month, progress: [], comparison: [] }, { status: 502 });
  }
}
