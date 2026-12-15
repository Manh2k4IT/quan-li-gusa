'use client';

import { useEffect, useSyncExternalStore } from 'react';

// Whether the desktop sidebar shows icons only. Kept in localStorage, with memory as a fallback when storage is blocked.
const COLLAPSE_KEY = 'gusa_sidebar_collapsed';
const listeners = new Set<() => void>();
let collapsedInMemory = false;

function read() {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return collapsedInMemory;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setSidebarCollapsed(value: boolean) {
  collapsedInMemory = value;
  try {
    window.localStorage.setItem(COLLAPSE_KEY, value ? '1' : '0');
  } catch {
    // Storage blocked: the in-memory value is used.
  }
  listeners.forEach((listener) => listener());
}

// Expanded on the server; the stored choice applies once the page hydrates.
export function useSidebarCollapsed() {
  return useSyncExternalStore(subscribe, read, () => false);
}

// Mirrors the state onto <html> so the stylesheet can lay the sidebar out. Call it once, in the header.
export function useSidebarCollapsedClass(collapsed: boolean) {
  useEffect(() => {
    document.documentElement.classList.toggle('sidebar-collapsed', collapsed);
  }, [collapsed]);
}
