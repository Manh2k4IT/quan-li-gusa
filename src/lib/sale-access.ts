// Pages each limited role can open. Every other page sends them back to the dashboard.
// Roles not listed here (CEO, MANAGER) can open every page.
const SALE_PAGES = ['/', '/customers', '/cash-flow', '/cash-flow-report', '/cash-flow-daily', '/ai-brain', '/ai-chat', '/ai-workflow'];
const CHIEF_ACCOUNTANT_PAGES = ['/', '/cash-flow', '/cash-flow-report', '/cash-flow-daily', '/ai-brain', '/ai-chat', '/ai-workflow'];

const LIMITED_PAGES: Record<string, string[]> = {
  SALE: SALE_PAGES,
  ACCOUNTANT: SALE_PAGES,
  CHIEF_ACCOUNTANT: CHIEF_ACCOUNTANT_PAGES,
};

export function isLimitedRole(role: string | undefined) {
  return Boolean(role && LIMITED_PAGES[role]);
}

export function isPageAllowed(role: string | undefined, pathname: string) {
  const pages = role ? LIMITED_PAGES[role] : undefined;
  if (!pages) return true;
  const path = pathname.replace(/\/+$/, '') || '/';
  return pages.includes(path);
}
