import { deriveFromErp } from '@/lib/erp-mirror';

export type Supplier = {
  code: string;
  name: string;
  phone: string | null;
  type: string;
  group: string;
  active: boolean;
  createdAt: string;
  invoiceCount: number;
  totalPurchased: number;
  outstanding: number;
  lastInvoiceAt: string | null;
};

const TYPE_LABELS: Record<string, string> = { Company: 'Công ty', Individual: 'Cá nhân', Partnership: 'Hợp tác' };
const text = (value: unknown) => String(value ?? '').trim();

// ERP suppliers with what was bought from them, from submitted purchase invoices (returns count as negative).
export function getErpSuppliers(): Promise<Supplier[]> {
  return deriveFromErp('suppliers', ['Supplier', 'Purchase Invoice'], (suppliers, invoices) => {
    const byCode = new Map(suppliers.map((supplier): [string, Supplier] => [supplier.name, {
      code: supplier.name,
      name: text(supplier.supplier_name) || supplier.name,
      phone: text(supplier.mobile_no) || null,
      type: TYPE_LABELS[text(supplier.supplier_type)] ?? text(supplier.supplier_type),
      group: text(supplier.supplier_group),
      active: !Number(supplier.disabled) && !Number(supplier.on_hold),
      createdAt: text(supplier.creation).slice(0, 10),
      invoiceCount: 0,
      totalPurchased: 0,
      outstanding: 0,
      lastInvoiceAt: null,
    }]));

    for (const invoice of invoices) {
      const supplier = byCode.get(text(invoice.supplier));
      if (!supplier || Number(invoice.docstatus) !== 1) continue;
      if (!Number(invoice.is_return)) supplier.invoiceCount += 1;
      supplier.totalPurchased += Number(invoice.base_grand_total) || 0;
      // Same rule as "phải trả" on the dashboard: only unpaid balances.
      supplier.outstanding += Math.max(0, Number(invoice.outstanding_amount) || 0);
      const date = text(invoice.posting_date);
      if (date && (!supplier.lastInvoiceAt || date > supplier.lastInvoiceAt)) supplier.lastInvoiceAt = date;
    }
    return [...byCode.values()];
  });
}
