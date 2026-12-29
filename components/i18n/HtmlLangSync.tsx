"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";

/**
 * Keeps `<html lang>` in step with the active app locale (WCAG 3.1.1).
 *
 * RootLayout renders `lang="en"` statically so prerendered routes stay
 * cookie-free (#1260); the real locale is only known inside LocaleProvider's
 * Suspense boundary. This client island writes it onto the document element
 * so screen readers pick the right voice and browsers select Japanese,
 * Simplified or Traditional Han glyph forms (and the matching `--font-cjk`
 * chain in app/globals.css) for CJK text.
 */
export function HtmlLangSync() {
  const locale = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return null;
}
