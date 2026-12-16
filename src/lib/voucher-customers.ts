import { getErpCustomerAddresses, getErpCustomers } from '@/lib/erp';

export type VoucherCustomer = { code: string; name: string; phone: string; address: string };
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

let memo: { customers: unknown; addresses: unknown; index: IndexedCustomer[] } | null = null;

async function getIndex() {
  const [customers, addresses] = await Promise.all([
    getErpCustomers(),
    // The list still works with names only if addresses cannot be read.
    getErpCustomerAddresses().catch((error) => {
      console.warn('ERP customer addresses unavailable:', error);
      return [] as Array<Record<string, unknown>>;
    }),
  ]);
  if (memo && memo.customers === customers && memo.addresses === addresses) return memo.index;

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

  const index = customers.map((customer) => {
    const code = text(customer.name);
    const name = text(customer.customer_name) || code;
    const address = addressOf.get(code);
    const phone = text(customer.mobile_no) || text(address?.phone);
    return {
      code,
      name,
      phone,
      address: address ? formatAddress(address) : '',
      searchName: normalizeSearch(name),
      searchCode: normalizeSearch(code),
      searchPhone: digitsOf(phone),
    };
  }).filter((customer) => customer.code);

  memo = { customers, addresses, index };
  return index;
}

export async function searchVoucherCustomers(query: string, limit = 8): Promise<VoucherCustomer[]> {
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

  return scored
    .sort((first, second) => first.score - second.score || first.customer.name.length - second.customer.name.length)
    .slice(0, limit)
    .map(({ customer }) => ({ code: customer.code, name: customer.name, phone: customer.phone, address: customer.address }));
}
