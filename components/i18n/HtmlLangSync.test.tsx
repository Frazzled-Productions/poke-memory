import { describe, it, expect, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { HtmlLangSync } from "./HtmlLangSync";

afterEach(() => {
  document.documentElement.lang = "en";
});

describe("HtmlLangSync", () => {
  it.each(["en", "ja", "zh-Hans", "zh-Hant"])("sets <html lang> to %s", (locale) => {
    render(
      <NextIntlClientProvider locale={locale} messages={{}}>
        <HtmlLangSync />
      </NextIntlClientProvider>,
    );
    expect(document.documentElement.lang).toBe(locale);
  });

  it("follows a locale switch without a reload", () => {
    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={{}}>
        <HtmlLangSync />
      </NextIntlClientProvider>,
    );
    rerender(
      <NextIntlClientProvider locale="ja" messages={{}}>
        <HtmlLangSync />
      </NextIntlClientProvider>,
    );
    expect(document.documentElement.lang).toBe("ja");
  });
});
