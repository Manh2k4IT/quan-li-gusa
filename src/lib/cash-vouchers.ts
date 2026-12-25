// Phiếu thu chi (Dòng tiền): account lists, validation and voucher numbering.
// Ported from the standalone "dong-tien" app; the account lists are unchanged.
import type { Role, SessionUser } from '@/lib/auth';

export type CashVoucherKind = 'thu' | 'chi';

export type PickerAccount = { group: string; icon: string; code: string; name: string; note: string; value: string };
export type CompanyBankAccount = { code: string; name: string; unit: string; value: string };

export const MAX_AMOUNT = 100_000_000_000;
export const BANK_TRANSFER = 'Chuyển khoản';
export const PAYMENT_METHODS = ['Tiền mặt', BANK_TRANSFER];

// Cash accounts are the 111x ones. A receipt puts cash into its target account, a payment takes it from its source account.
export const isCashAccount = (value: string) => value.startsWith('111');
export const cashAccountField = (kind: CashVoucherKind) => (kind === 'chi' ? 'sourceAccount' as const : 'targetAccount' as const);

// 1111.01 used to be named "Chi nhánh 01"; vouchers saved before the rename still hold the old value.
const RENAMED_ACCOUNTS: Record<string, string> = {
  '1111.01 - Chi nhánh 01': '1111.01 - Văn phòng',
  '1111.01 - Tiền Việt Nam - Chi nhánh 01': '1111.01 - Tiền Việt Nam - Văn phòng',
};
export const currentAccount = (value: string) => RENAMED_ACCOUNTS[value] ?? value;

// Tài khoản nguồn của phiếu chi: chi tiền mặt (111x) và chi chuyển khoản (112x). Giá trị lưu là "số - tên".
export const SOURCE_ACCOUNTS: PickerAccount[] = [
  { group: 'Chi tiền mặt', icon: 'cash', code: '1111.01', label: 'Tiền Việt Nam - Văn phòng', name: 'Văn phòng', note: 'Tiền Việt Nam' },
  { group: 'Chi tiền mặt', icon: 'cash', code: '1111.02', label: 'Tiền Việt Nam - Kho vải Quận 4', name: 'Kho vải Quận 4', note: 'Tiền Việt Nam' },
  { group: 'Chi tiền mặt', icon: 'cash', code: '1111.03', label: 'Tiền Việt Nam - Thời Trang Q4', name: 'Thời Trang Q4', note: 'Tiền Việt Nam' },
  { group: 'Chi tiền mặt', icon: 'cash', code: '1111.04', label: 'Tiền Việt Nam - Kho vải Bến Thành', name: 'Kho vải Bến Thành', note: 'Tiền Việt Nam' },
  { group: 'Chi tiền mặt', icon: 'cash', code: '1111.05', label: 'Tiền quỹ két nhà', name: 'Tiền quỹ két nhà', note: '' },
  { group: 'Chi tiền mặt', icon: 'cash', code: '1112', label: 'Ngoại tệ', name: 'Ngoại tệ', note: '' },
  { group: 'Chi tiền mặt', icon: 'cash', code: '1113', label: 'Vàng tiền tệ', name: 'Vàng tiền tệ', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.01', label: 'Công ty', name: 'Công ty', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.010', label: 'Techcombank Minh Trang', name: 'Techcombank Minh Trang', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.02', label: 'MB Kho vải Quận 4', name: 'MB Kho vải Quận 4', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.03', label: 'ACB Xưởng May', name: 'ACB Xưởng May', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.04', label: 'Vietcombank Bến Thành', name: 'Vietcombank Bến Thành', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.05', label: 'ACB Hồng Điệp', name: 'ACB Hồng Điệp', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.06', label: 'ACB Kim Yến', name: 'ACB Kim Yến', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.07', label: 'ACB Kho vải Quận 4', name: 'ACB Kho vải Quận 4', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.08', label: 'BIDV', name: 'BIDV', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1121.09', label: 'VPBank', name: 'VPBank', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1122', label: 'Ngoại tệ', name: 'Ngoại tệ', note: '' },
  { group: 'Chi chuyển khoản', icon: 'bank', code: '1123', label: 'Vàng tiền tệ', name: 'Vàng tiền tệ', note: '' },
].map(({ label, ...account }) => ({ ...account, value: `${account.code} - ${label}` }));

// Tài khoản đích của phiếu thu: tiền mặt (111x) và ngân hàng (112x).
export const TARGET_ACCOUNTS = [
  '1111.01 - Văn phòng',
  '1111.02 - Kho vải Quận 4',
  '1111.03 - Thời Trang Q4',
  '1111.04 - Kho vải Bến Thành',
  '1111.05 - Tiền quỹ két nhà',
  '1112 - Ngoại tệ',
  '1113 - Vàng tiền tệ',
  '1121.01 - Công ty',
  '1121.010 - Techcombank Minh Trang',
  '1121.02 - MB Kho vải Quận 4',
  '1121.03 - ACB Xưởng May',
  '1121.04 - Vietcombank Bến Thành',
  '1121.05 - ACB Hồng Điệp',
  '1121.06 - ACB Kim Yến',
  '1121.07 - ACB Kho vải Quận 4',
  '1121.08 - BIDV',
  '1121.09 - VPBank',
  '1122 - Ngoại tệ',
  '1123 - Vàng tiền tệ',
];

// Tài khoản ngân hàng Công ty: số tài khoản, tên, đơn vị. Giá trị lưu là "số - tên".
export const COMPANY_BANK_ACCOUNTS: CompanyBankAccount[] = [
  { code: '1121.01', name: 'Công ty', unit: 'Công ty' },
  { code: '1121.010', name: 'Techcombank Minh Trang', unit: 'Chưa rõ' },
  { code: '1121.02', name: 'MB Kho vải Quận 4', unit: 'CN02' },
  { code: '1121.03', name: 'ACB Xưởng May', unit: 'Xưởng May' },
  { code: '1121.04', name: 'Vietcombank Bến Thành', unit: 'CN04' },
  { code: '1121.05', name: 'ACB Hồng Điệp', unit: 'Chưa rõ' },
  { code: '1121.06', name: 'ACB Kim Yến', unit: 'Chưa rõ' },
  { code: '1121.07', name: 'ACB Kho vải Quận 4', unit: 'CN02' },
  { code: '1121.08', name: 'BIDV', unit: 'Chưa rõ' },
  { code: '1121.09', name: 'VPBank', unit: 'Chưa rõ' },
  { code: '1122', name: 'Ngoại tệ', unit: 'Chung' },
  { code: '1123', name: 'Vàng tiền tệ', unit: 'Chung' },
].map((account) => ({ ...account, value: `${account.code} - ${account.name}` }));

// Tài khoản nguồn của phiếu thu: khách hàng (phải thu) và nhà cung cấp hoàn tiền (phải trả).
// Giá trị lưu là "số - tên - chi nhánh".
export const RECEIPT_SOURCE_ACCOUNTS: PickerAccount[] = [
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '131.01', name: 'Phải thu của khách hàng', note: 'Chi nhánh 01' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '131.02', name: 'Phải thu của khách hàng', note: 'Kho vải Quận 4' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '131.03', name: 'Phải thu của khách hàng', note: 'Thời Trang Q4' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '131.04', name: 'Phải thu của khách hàng', note: 'Kho vải Bến Thành' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '1388.01', name: 'Phải thu khác', note: 'Chi nhánh 01' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '1388.02', name: 'Phải thu khác', note: 'Kho vải Quận 4' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '1388.03', name: 'Phải thu khác', note: 'Thời Trang Q4' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '1388.04', name: 'Phải thu khác', note: 'Kho vải Bến Thành' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '141.01', name: 'Tạm ứng', note: 'Chi nhánh 01' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '141.02', name: 'Tạm ứng', note: 'Kho vải Quận 4' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '141.03', name: 'Tạm ứng', note: 'Thời Trang Q4' },
  { group: 'Khách hàng · phải thu', icon: 'customer', code: '141.04', name: 'Tạm ứng', note: 'Kho vải Bến Thành' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '331.01', name: 'Phải trả cho người bán', note: 'Chi nhánh 01' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '331.02', name: 'Phải trả cho người bán', note: 'Kho vải Quận 4' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '331.03', name: 'Phải trả cho người bán', note: 'Thời Trang Q4' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '331.04', name: 'Phải trả cho người bán', note: 'Kho vải Bến Thành' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '1388.05', name: 'Phải thu khác', note: 'Nhà cung cấp' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '3341', name: 'Phải trả công nhân viên', note: '' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '3388.01', name: 'Phải trả, phải nộp khác', note: 'Chi nhánh 01' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '3388.02', name: 'Phải trả, phải nộp khác', note: 'Kho vải Quận 4' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '3388.03', name: 'Phải trả, phải nộp khác', note: 'Thời Trang Q4' },
  { group: 'Nhà cung cấp hoàn tiền · phải trả', icon: 'supplier', code: '3388.04', name: 'Phải trả, phải nộp khác', note: 'Kho vải Bến Thành' },
].map((account) => ({ ...account, value: [account.code, account.name, account.note].filter(Boolean).join(' - ') }));

// Tài khoản đích của phiếu chi: nợ phải trả và quỹ (331–357). Chỉ tài khoản chi tiết được chọn;
// tài khoản tổng hợp (nhóm) là tiêu đề nhóm. 331 và 3388 tách theo chi nhánh.
const BRANCHES = ['Chi nhánh 01', 'Kho vải Quận 4', 'Thời Trang Q4', 'Kho vải Bến Thành'];
const byBranch = (code: string, parent: string): [string, string, string][] =>
  BRANCHES.map((branch, index) => [`${code}.0${index + 1}`, branch, parent]);

// [số hiệu nhóm, tên nhóm, [số, tên, ghi chú][]]
const PAYMENT_TARGET_TREE: [string, string, [string, string, string?][]][] = [
  ['331', 'Phải trả cho người bán', [...byBranch('331', 'Phải trả cho người bán'), ['3319', 'Hàng nhận chưa có hóa đơn']]],
  ['333', 'Thuế và các khoản phải nộp Nhà nước', [
    ['33311', 'Thuế GTGT đầu ra', 'Thuế GTGT phải nộp'],
    ['33312', 'Thuế GTGT hàng nhập khẩu', 'Thuế GTGT phải nộp'],
    ['3332', 'Thuế tiêu thụ đặc biệt'],
    ['3333', 'Thuế xuất nhập khẩu'],
    ['3334', 'Thuế thu nhập doanh nghiệp'],
    ['3335', 'Thuế thu nhập cá nhân'],
    ['3336', 'Thuế tài nguyên'],
    ['3337', 'Thuế nhà đất, tiền thuê đất'],
    ['33381', 'Thuế bảo vệ môi trường', 'Thuế BVMT và các loại thuế khác'],
    ['33382', 'Các loại thuế khác', 'Thuế BVMT và các loại thuế khác'],
    ['3339', 'Phí, lệ phí và các khoản phải nộp khác'],
  ]],
  ['334', 'Phải trả người lao động', [['3341', 'Phải trả công nhân viên'], ['3348', 'Phải trả người lao động khác']]],
  ['335', 'Chi phí phải trả', [['335', 'Chi phí phải trả']]],
  ['336', 'Phải trả nội bộ', [
    ['3361', 'Phải trả nội bộ về vốn kinh doanh'],
    ['3362', 'Phải trả nội bộ về chênh lệch tỷ giá'],
    ['3363', 'Phải trả nội bộ về chi phí đi vay đủ điều kiện được vốn hóa'],
    ['3368', 'Phải trả nội bộ khác'],
  ]],
  ['337', 'Thanh toán theo tiến độ kế hoạch hợp đồng xây dựng', [['337', 'Thanh toán theo tiến độ kế hoạch hợp đồng xây dựng']]],
  ['338', 'Phải trả, phải nộp khác', [
    ['3381', 'Tài sản thừa chờ xử lý'],
    ['3382', 'Kinh phí công đoàn'],
    ['3383', 'Bảo hiểm xã hội'],
    ['3384', 'Bảo hiểm y tế'],
    ['3385', 'Phải trả cổ phần hóa'],
    ['3386', 'Bảo hiểm thất nghiệp'],
    ['3387', 'Doanh thu chưa thực hiện'],
    ...byBranch('3388', 'Phải trả, phải nộp khác'),
  ]],
  ['341', 'Vay dài hạn', [['3411', 'Các khoản đi vay'], ['3412', 'Nợ thuê tài chính']]],
  ['343', 'Trái phiếu phát hành', [
    ['34311', 'Mệnh giá', 'Trái phiếu thường'],
    ['34312', 'Chiết khấu', 'Trái phiếu thường'],
    ['34313', 'Phụ trội', 'Trái phiếu thường'],
    ['3432', 'Trái phiếu chuyển đổi'],
  ]],
  ['344', 'Nhận ký quỹ, ký cược dài hạn', [['344', 'Nhận ký quỹ, ký cược dài hạn']]],
  ['347', 'Thuế thu nhập hoãn lại phải trả', [['347', 'Thuế thu nhập hoãn lại phải trả']]],
  ['352', 'Dự phòng phải trả', [
    ['3521', 'Bảo hành sản phẩm hàng hóa'],
    ['3522', 'Bảo hành công trình xây dựng'],
    ['3523', 'Tái cơ cấu doanh nghiệp'],
    ['3524', 'Dự phòng phải trả khác'],
  ]],
  ['353', 'Quỹ khen thưởng, phúc lợi', [
    ['3531', 'Quỹ khen thưởng'],
    ['3532', 'Quỹ phúc lợi'],
    ['3533', 'Quỹ phúc lợi đã hình thành TSCĐ'],
    ['3534', 'Quỹ thưởng ban điều hành công ty'],
  ]],
  ['356', 'Quỹ phát triển khoa học và công nghệ', [['3561', 'Quỹ phát triển KH&CN'], ['3562', 'Quỹ phát triển KH&CN đã hình thành TSCĐ']]],
  ['357', 'Quỹ bình ổn giá', [['357', 'Quỹ bình ổn giá']]],
];

const PAYMENT_TARGET_ICONS: Record<string, string> = { '331': 'supplier', '334': 'customer' };

export const PAYMENT_TARGET_ACCOUNTS: PickerAccount[] = PAYMENT_TARGET_TREE.flatMap(([groupCode, groupName, items]) =>
  items.map(([code, name, note = '']) => ({
    group: `${groupCode} · ${groupName}`,
    icon: PAYMENT_TARGET_ICONS[groupCode] ?? 'ledger',
    code,
    name,
    note,
    // Tài khoản theo chi nhánh giữ dạng cũ "331.01 - Phải trả cho người bán - Chi nhánh 01".
    value: BRANCHES.includes(name) ? `${code} - ${note} - ${name}` : `${code} - ${name}`,
  })),
);

export const ACCOUNT_LISTS = {
  paymentMethods: PAYMENT_METHODS,
  sourceAccounts: SOURCE_ACCOUNTS,
  receiptSourceAccounts: RECEIPT_SOURCE_ACCOUNTS,
  targetAccounts: TARGET_ACCOUNTS,
  paymentTargetAccounts: PAYMENT_TARGET_ACCOUNTS,
  companyBankAccounts: COMPANY_BANK_ACCOUNTS,
};

// The cash (111x) and bank (112x) accounts, which the CEO can hand out per person.
export const MONEY_ACCOUNT_CODES = SOURCE_ACCOUNTS.map((account) => account.code);
const BANK_CODES = MONEY_ACCOUNT_CODES.filter((code) => !isCashAccount(code));

// User.cashAccounts: a JSON list of account codes, or null when the CEO has not set any.
export function parseAccountCodes(value?: string | null): string[] | null {
  if (!value) return null;
  const codes: unknown = JSON.parse(value);
  return Array.isArray(codes) ? MONEY_ACCOUNT_CODES.filter((code) => codes.includes(code)) : null;
}

// Without a list from the CEO, someone assigned to a store (Phân loại in Quản lý người dùng) uses only that store's
// accounts below and sees their vouchers (banks: see the units in COMPANY_BANK_ACCOUNTS). A store without a bank
// account of its own may still put any bank on a voucher, or it could not record transfers. "Tổng điều hành" and "Chưa phân loại" are not tied to a store and use them all.
const CATEGORY_ACCOUNTS: Record<string, { cash: string; banks: string[] }> = {
  'Kho vải Quận 4': { cash: '1111.02', banks: ['1121.02', '1121.07'] },
  'Thời trang Quận 4': { cash: '1111.03', banks: [] },
  'Kho vải Bến Thành': { cash: '1111.04', banks: ['1121.04'] },
};

// Accounts a category may put on a voucher, or null when it may use all.
export function usableAccountCodes(category: string): string[] | null {
  const store = CATEGORY_ACCOUNTS[category];
  return store ? [store.cash, ...(store.banks.length ? store.banks : BANK_CODES)] : null;
}

// Accounts whose vouchers a category sees.
export function defaultAccountCodes(category: string): string[] {
  if (category === 'Tổng điều hành') return MONEY_ACCOUNT_CODES;
  const store = CATEGORY_ACCOUNTS[category];
  return store ? [store.cash, ...store.banks] : [];
}

// Accounts to list in the report filter and the daily table: the person's own ones, plus any other they may use
// that a voucher they see is on.
export function listedAccountCodes(ownCodes: string[], usableCodes: string[] | null, vouchers: VoucherAccounts[]) {
  const used = new Set(vouchers.flatMap((voucher) => [voucher.sourceAccount, voucher.targetAccount, voucher.companyBankAccount]).map((value) => value.split(' - ')[0]));
  return (usableCodes ?? MONEY_ACCOUNT_CODES).filter((code) => ownCodes.includes(code) || used.has(code));
}

// Only cash and bank accounts are ever restricted.
const mayUseAccount = (value: string, codes: string[] | null) => {
  const code = value.split(' - ')[0];
  return !codes || !MONEY_ACCOUNT_CODES.includes(code) || codes.includes(code);
};

export const accountListsFor = (codes: string[] | null) => ({
  ...ACCOUNT_LISTS,
  sourceAccounts: SOURCE_ACCOUNTS.filter((account) => mayUseAccount(account.value, codes)),
  targetAccounts: TARGET_ACCOUNTS.filter((value) => mayUseAccount(value, codes)),
  companyBankAccounts: COMPANY_BANK_ACCOUNTS.filter((account) => mayUseAccount(account.value, codes)),
});

type VoucherAccounts = { sourceAccount: string; targetAccount: string; companyBankAccount: string };

// When editing, an account the voucher already had may stay even if this person may not pick it.
export function assertAccountAccess(fields: VoucherAccounts, codes: string[] | null, saved?: VoucherAccounts) {
  for (const field of ['sourceAccount', 'targetAccount', 'companyBankAccount'] as const) {
    if (!mayUseAccount(fields[field], codes) && fields[field] !== currentAccount(saved?.[field] ?? '')) {
      fail('Bạn chỉ được dùng tài khoản tiền mặt và ngân hàng mình được phân quyền.');
    }
  }
}

// Who sees which voucher is decided in cash-voucher-access.ts; only the CEO and Kế toán trưởng can delete one.
export const canAssignAccounts = (role: Role) => role === 'CEO';
export const canDeleteVouchers = (role: Role) => role === 'CEO' || role === 'CHIEF_ACCOUNTANT';
export const voucherOwnerKey = (session: SessionUser) => session.id || session.email;

// A voucher stays editable for 12 hours after it is created, and only by the person who made it.
// CEO, Quản lý (admin) and Kế toán trưởng can edit any voucher at any time.
export const EDIT_WINDOW_MS = 12 * 60 * 60 * 1000;
export const canEditAnytime = (role: Role) => role === 'CEO' || role === 'MANAGER' || role === 'CHIEF_ACCOUNTANT';
export const editDeadline = (createdAt: Date | string) => new Date(createdAt).getTime() + EDIT_WINDOW_MS;

// Why this session may not edit the voucher, or null when it may.
export function editBlockReason(session: SessionUser, voucher: { createdById: string; createdAt: Date | string }, now = Date.now()) {
  if (canEditAnytime(session.role)) return null;
  if (voucher.createdById !== voucherOwnerKey(session)) return 'Bạn chỉ được sửa phiếu do mình lập.';
  if (now >= editDeadline(voucher.createdAt)) return 'Đã quá 12 giờ kể từ lúc lập phiếu, không thể sửa nữa.';
  return null;
}

export class VoucherInputError extends Error {}

const text = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const fail = (message: string): never => {
  throw new VoucherInputError(message);
};

export function validateVoucher(payload: Record<string, unknown>) {
  const kind: CashVoucherKind = payload.kind === 'chi' ? 'chi' : payload.kind === 'thu' ? 'thu' : fail('Loại phiếu không hợp lệ.');
  const customerName = text(payload.customerName, 150) || fail('Vui lòng nhập tên khách hàng.');
  const address = text(payload.address, 250) || fail('Vui lòng nhập địa chỉ.');
  const phone = text(payload.phone, 20) || fail('Vui lòng nhập số điện thoại.');
  const orderCode = text(payload.orderCode, 60) || (kind === 'chi' ? '' : fail('Vui lòng nhập mã đơn hàng.'));
  const description = text(payload.description, 1000) || fail('Vui lòng nhập diễn giải.');
  if (!/^[0-9+ ().-]{6,20}$/.test(phone)) fail('Số điện thoại không hợp lệ.');
  const amount = Number(String(payload.amount ?? '').replace(/[^\d]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) fail('Số tiền phải lớn hơn 0.');
  const paymentMethod = text(payload.paymentMethod, 40);
  if (!PAYMENT_METHODS.includes(paymentMethod)) fail('Vui lòng chọn phương thức thanh toán.');
  // Cash vouchers carry only the cash account (111x) the money went into or came out of.
  if (paymentMethod !== BANK_TRANSFER) {
    const field = cashAccountField(kind);
    const cashAccount = currentAccount(text(payload[field], 120));
    const allowed = kind === 'chi' ? SOURCE_ACCOUNTS.map((account) => account.value) : TARGET_ACCOUNTS;
    if (cashAccount && !(isCashAccount(cashAccount) && allowed.includes(cashAccount))) fail('Tài khoản tiền mặt không có trong danh sách.');
    return { kind, customerName, address, phone, orderCode, amount, paymentMethod, description, sourceAccount: '', targetAccount: '', companyBankAccount: '', [field]: cashAccount };
  }
  const sourceAccount = currentAccount(text(payload.sourceAccount, 120));
  const allowedSources = (kind === 'thu' ? RECEIPT_SOURCE_ACCOUNTS : SOURCE_ACCOUNTS).map((account) => account.value);
  if (sourceAccount && !allowedSources.includes(sourceAccount)) fail('Tài khoản ghi có không có trong danh sách.');
  const targetAccount = currentAccount(text(payload.targetAccount, 120));
  const allowedTargets = kind === 'chi' ? PAYMENT_TARGET_ACCOUNTS.map((account) => account.value) : TARGET_ACCOUNTS;
  if (targetAccount && !allowedTargets.includes(targetAccount)) fail('Tài khoản ghi nợ không có trong danh sách.');
  const companyBankAccount = text(payload.companyBankAccount, 150) || fail('Vui lòng chọn tài khoản ngân hàng Công ty.');
  if (!COMPANY_BANK_ACCOUNTS.some((account) => account.value === companyBankAccount)) fail('Tài khoản ngân hàng Công ty không có trong danh sách.');
  return { kind, customerName, address, phone, orderCode, amount, paymentMethod, description, sourceAccount, targetAccount, companyBankAccount };
}

// "PT-2612-" for a receipt made in December 2026 (Vietnam time).
export function voucherCodePrefix(kind: CashVoucherKind, date: Date) {
  const [year, month] = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).split('-');
  return `${kind === 'chi' ? 'PC' : 'PT'}-${year.slice(2)}${month}-`;
}

export function nextVoucherCode(prefix: string, usedCodes: string[]) {
  const used = usedCodes.map((code) => Number(code.slice(prefix.length)) || 0);
  return `${prefix}${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
}
