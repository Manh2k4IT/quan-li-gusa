import { getErpCustomerAddresses, getErpCustomers } from '@/lib/erp';
import { getErpSuppliers, type Supplier } from '@/lib/suppliers';

// Someone a voucher can be made out to: an ERP customer or supplier.
export type VoucherCustomer = { type: 'customer' | 'supplier'; code: string; name: string; phone: string; address: string };
type IndexedCustomer = VoucherCustomer & { searchName: string; searchCode: string; searchPhone: string };

export const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
const digitsOf = (value: string) => value.replace(/\D/g, '');
const text = (value: unknown) => String(value ?? '').trim();

// "12 Lê Lợi, Quận 1" + "Hồ Chí Minh": parts already contained in the line are skipped.
function formatAddress(row: Record<string, unknown>) {
  const parts: string[] = [];
  for (const part of [row.address_line1, row.address_line2, row.city, row.state].map(text)) {
    if (part && !parts.some((existing) => normalizeSearch(existing).includes(normalizeSearch(part)))) parts.push(part);
  }
  return parts.join(', ');
}

// Suppliers are few, so this many places are kept for them among thousands of matching customers.
const SUPPLIER_PLACES = 3;

let memo: { customers: unknown; addresses: unknown; suppliers: unknown; index: IndexedCustomer[] } | null = null;

async function getIndex() {
  const [customers, addresses, suppliers] = await Promise.all([
    getErpCustomers(),
    // The list still works with names only if addresses cannot be read.
    getErpCustomerAddresses().catch((error) => {
      console.warn('ERP customer addresses unavailable:', error);
      return [] as Array<Record<string, unknown>>;
    }),
    getErpSuppliers().catch((error) => {
      console.warn('ERP suppliers unavailable:', error);
      return [] as Supplier[];
    }),
  ]);
  if (memo && memo.customers === customers && memo.addresses === addresses && memo.suppliers === suppliers) return memo.index;

  // A customer's primary address wins, then the most recently changed one.
  const addressOf = new Map<string, Record<string, unknown>>();
  for (const row of addresses) {
    const code = text(row.link_name);
    if (!code) continue;
    const current = addressOf.get(code);
    const better = !current
      || (Number(row.is_primary_address) === 1 && Number(current.is_primary_address) !== 1)
      || (Number(row.is_primary_address) === Number(current.is_primary_address) && text(row.modified) > text(current.modified));
    if (better) addressOf.set(code, row);
  }

  const toEntry = (entry: VoucherCustomer): IndexedCustomer => ({
    ...entry,
    searchName: normalizeSearch(entry.name),
    searchCode: normalizeSearch(entry.code),
    searchPhone: digitsOf(entry.phone),
  });

  const customerEntries = customers.map((customer) => {
    const code = text(customer.name);
    const name = text(customer.customer_name) || code;
    const address = addressOf.get(code);
    const phone = text(customer.mobile_no) || text(address?.phone);
    return toEntry({ type: 'customer', code, name, phone, address: address ? formatAddress(address) : '' });
  }).filter((customer) => customer.code);
  const supplierEntries = suppliers.filter((supplier) => supplier.active)
    .map((supplier) => toEntry({ type: 'supplier', code: supplier.code, name: supplier.name, phone: supplier.phone ?? '', address: '' }));
  const index = [...customerEntries, ...supplierEntries];

  memo = { customers, addresses, suppliers, index };
  return index;
}

// `first` is the kind listed first among equally good matches: suppliers when paying, customers when collecting.
const toResult = ({ type, code, name, phone, address }: IndexedCustomer): VoucherCustomer => ({ type, code, name, phone, address });
const collator = new Intl.Collator('vi', { numeric: true });
const isReadable = (name: string) => /^\p{L}/u.test(name) && !name.includes('**');
let sorted: { index: IndexedCustomer[]; byName: IndexedCustomer[] } | null = null;

// Everyone in alphabetical order, a part at a time; `prefix` keeps only names starting with it.
// Names starting with a digit or symbol, and ones masked by marketplaces ("D******h"), come last.
export async function browseVoucherCustomers(prefix: string, offset: number, limit = 30): Promise<{ customers: VoucherCustomer[]; hasMore: boolean }> {
  const index = await getIndex();
  if (sorted?.index !== index) {
    const byName = [...index].sort((a, b) => Number(isReadable(b.name)) - Number(isReadable(a.name)) || collator.compare(a.name, b.name));
    sorted = { index, byName };
  }
  const needle = normalizeSearch(prefix);
  const matches = needle ? sorted.byName.filter((customer) => customer.searchName.startsWith(needle)) : sorted.byName;
  return { customers: matches.slice(offset, offset + limit).map(toResult), hasMore: matches.length > offset + limit };
}

export async function searchVoucherCustomers(query: string, first: VoucherCustomer['type'] = 'customer', limit = 8): Promise<VoucherCustomer[]> {
  const needle = normalizeSearch(query);
  if (!needle) return [];
  const words = needle.split(' ');
  const digits = digitsOf(needle);
  const phoneSearch = digits.length >= 3 && digits.length >= needle.replace(/\s/g, '').length - 1;

  const scored: { customer: IndexedCustomer; score: number }[] = [];
  for (const customer of await getIndex()) {
    let score = -1;
    if (customer.searchName === needle) score = 0;
    else if (customer.searchName.startsWith(needle)) score = 1;
    else if (customer.searchName.includes(` ${needle}`)) score = 2;
    else if (words.every((word) => customer.searchName.includes(word))) score = 3;
    else if (customer.searchCode.includes(needle)) score = 4;
    else if (phoneSearch && customer.searchPhone.includes(digits)) score = 4;
    if (score >= 0) scored.push({ customer, score });
  }

  const rank = (type: VoucherCustomer['type']) => (type === first ? 0 : 1);
  scored.sort((a, b) => a.score - b.score || rank(a.customer.type) - rank(b.customer.type) || a.customer.name.length - b.customer.name.length);
  const suppliers = scored.filter(({ customer }) => customer.type === 'supplier');
  const customers = scored.filter(({ customer }) => customer.type === 'customer');
  const supplierCount = Math.min(suppliers.length, Math.max(SUPPLIER_PLACES, limit - customers.length));
  const chosen = new Set([...suppliers.slice(0, supplierCount), ...customers.slice(0, limit - supplierCount)]);

  return scored
    .filter((item) => chosen.has(item))
    .map(({ customer }) => toResult(customer));
}
