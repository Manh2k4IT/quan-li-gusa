import { NextRequest, NextResponse } from 'next/server';
import { getErpFashionMonthlyComparison, getErpFashionPipelineData } from '@/lib/erp';

function getDateRange(request: NextRequest) {
  const requestedYear = Number(request.nextUrl.searchParams.get('year') ?? new Date().getFullYear());
  const year = Number.isFinite(requestedYear) && requestedYear > 2000 ? requestedYear : new Date().getFullYear();
  const fromMonth = Math.min(Math.max(Number(request.nextUrl.searchParams.get('fromMonth') ?? 1), 1), 12);
  const toMonth = Math.min(Math.max(Number(request.nextUrl.searchParams.get('toMonth') ?? 12), 1), 12);
  const startMonth = Math.min(fromMonth, toMonth);
  const endMonth = Math.max(fromMonth, toMonth);
  const fromDate = `${year}-${String(startMonth).padStart(2, '0')}-01`;
  const lastDay = new Date(year, endMonth, 0).getDate();
  const toDate = `${year}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  return { fromDate, toDate, year };
}

export async function GET(request: NextRequest) {
  try {
    const { fromDate, toDate, year } = getDateRange(request);
    const progressOnly = request.nextUrl.searchParams.get('progressOnly') === '1';
    const comparisonOnly = request.nextUrl.searchParams.get('comparisonOnly') === '1';
    const pipeline = comparisonOnly ? [] : await getErpFashionPipelineData(fromDate, toDate);
    const comparison = progressOnly ? [] : await getErpFashionMonthlyComparison(year);
    return NextResponse.json({ fromDate, toDate, year, pipeline, comparison });
  } catch (error) {
    console.error('Pipeline ERP API error:', error);
    return NextResponse.json({ message: 'ERP chưa xác thực được API key/secret.', pipeline: [], comparison: [] }, { status: 502 });
  }
}