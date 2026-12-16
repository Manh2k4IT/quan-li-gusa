// Pages a Sale account can open. Every other page sends them back to the dashboard.
const SALE_PAGES = ['/', '/customers', '/cash-flow', '/cash-flow-report', '/cash-flow-daily', '/ai-brain', '/ai-chat', '/ai-workflow'];

export function isSalePageAllowed(pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/';
  return SALE_PAGES.includes(path);
}
