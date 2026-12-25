/**
 * Component and locale tests for AccountSwitchErrorBanner (#2477).
 *
 * Covers both visibility states (hidden when accountSwitchFailed is false,
 * alert rendered with exact approved copy when true) and all four supported
 * locales (en, ja, zh-Hans, zh-Hant) using the real message catalogues.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  renderWithIntl,
  renderJa,
  renderZhHans,
  renderZhHant,
  screen,
} from "@/components/test-utils/renderWithIntl";
import enMessages from "@/messages/en.json";
import jaMessages from "@/messages/ja.json";
import zhHansMessages from "@/messages/zh-Hans.json";
import zhHantMessages from "@/messages/zh-Hant.json";
import { AccountSwitchErrorBanner } from "./AccountSwitchErrorBanner";

const mockUseAuth = vi.fn();

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => mockUseAuth(),
}));

const APPROVED_EN_COPY =
  "Could not switch accounts on this browser because local storage could not be cleared. Try again, or clear site data in your browser settings.";

describe("AccountSwitchErrorBanner", () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue({
      user: null,
      loading: false,
      db: null,
      accountSwitchFailed: false,
    });
  });

  it("renders nothing when accountSwitchFailed is false", () => {
    renderWithIntl(<AccountSwitchErrorBanner />, { locale: "en" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders the exact approved English message in an alert when accountSwitchFailed is true", () => {
    mockUseAuth.mockReturnValue({
      user: null,
      loading: false,
      db: null,
      accountSwitchFailed: true,
    });

    renderWithIntl(<AccountSwitchErrorBanner />, { locale: "en" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(APPROVED_EN_COPY);
    expect((enMessages.auth as Record<string, unknown>).accountSwitchFailed).toBe(
      APPROVED_EN_COPY,
    );
  });

  it("renders translated copy in Japanese", () => {
    mockUseAuth.mockReturnValue({
      user: null,
      loading: false,
      db: null,
      accountSwitchFailed: true,
    });

    renderJa(<AccountSwitchErrorBanner />);

    const alert = screen.getByRole("alert");
    const expected = (jaMessages.auth as Record<string, unknown>)
      .accountSwitchFailed as string;
    expect(expected).toBeTruthy();
    expect(expected).not.toBe(APPROVED_EN_COPY);
    expect(alert).toHaveTextContent(expected);
  });

  it("renders translated copy in Simplified Chinese", () => {
    mockUseAuth.mockReturnValue({
      user: null,
      loading: false,
      db: null,
      accountSwitchFailed: true,
    });

    renderZhHans(<AccountSwitchErrorBanner />);

    const alert = screen.getByRole("alert");
    const expected = (zhHansMessages.auth as Record<string, unknown>)
      .accountSwitchFailed as string;
    expect(expected).toBeTruthy();
    expect(expected).not.toBe(APPROVED_EN_COPY);
    expect(alert).toHaveTextContent(expected);
  });

  it("renders translated copy in Traditional Chinese", () => {
    mockUseAuth.mockReturnValue({
      user: null,
      loading: false,
      db: null,
      accountSwitchFailed: true,
    });

    renderZhHant(<AccountSwitchErrorBanner />);

    const alert = screen.getByRole("alert");
    const expected = (zhHantMessages.auth as Record<string, unknown>)
      .accountSwitchFailed as string;
    expect(expected).toBeTruthy();
    expect(expected).not.toBe(APPROVED_EN_COPY);
    expect(alert).toHaveTextContent(expected);
  });
});
