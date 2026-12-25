/**
 * i18n-leak test for AccountSwitchErrorBanner (#2477).
 *
 * Renders the banner in its visible error state under the pseudo-locale and
 * asserts that an alert renders and every visible text node is sentinel-
 * bracketed (sourced from the message catalogue) or allowlisted.
 */
import { describe, it, expect, vi } from "vitest";
import { renderPseudo, screen } from "@/components/test-utils/renderWithIntl";
import { isAllowlisted } from "@/scripts/i18n-leak-allowlist";
import { AccountSwitchErrorBanner } from "./AccountSwitchErrorBanner";

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    db: null,
    accountSwitchFailed: true,
  }),
}));

const SENTINEL_RE = /^\[[\s\S]*\]$/;

function collectLeaks(container: HTMLElement): string[] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const leaks: string[] = [];
  let node = walker.nextNode();
  while (node) {
    const text = (node.textContent ?? "").trim();
    if (text && !SENTINEL_RE.test(text) && !isAllowlisted(text)) {
      leaks.push(text);
    }
    node = walker.nextNode();
  }
  return leaks;
}

describe("AccountSwitchErrorBanner - i18n leak", () => {
  it("renders the alert with no untranslated English strings under pseudo-locale", () => {
    const { container } = renderPseudo(<AccountSwitchErrorBanner />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(collectLeaks(container)).toEqual([]);
  });
});
