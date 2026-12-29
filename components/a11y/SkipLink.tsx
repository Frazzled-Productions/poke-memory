"use client";

import { useTranslations } from "next-intl";

/**
 * "Skip to main content" link (WCAG 2.4.1). The first focusable element in
 * the document; hidden until it receives keyboard focus, then jumps past the
 * nav chrome to the `#main-content` region (MobileNavPaddingWrapper).
 */
export function SkipLink() {
  const t = useTranslations("a11y");
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-surface-fg focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[var(--theme-accent)]"
    >
      {t("skipToMain")}
    </a>
  );
}
