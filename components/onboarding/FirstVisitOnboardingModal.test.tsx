/**
 * Unit tests for FirstVisitOnboardingModal (#1103, #1369).
 *
 * Covers: open on fresh visit, dismiss persists flag, does not re-open after
 * dismiss, Settings reset re-opens it, locale rendering (ja), and
 * MachineTranslationBanner visibility inside the modal.
 *
 * All renders use renderWithIntl / renderJa so the real message catalogues are
 * exercised - bare render is intentionally avoided here.
 */

import {
  renderWithIntl,
  renderJa,
  renderZhHans,
  renderZhHant,
  screen,
  act,
  fireEvent,
} from "@/components/test-utils/renderWithIntl";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { FirstVisitOnboardingModal } from "@/components/onboarding/FirstVisitOnboardingModal";
import { saveSettings, loadSettings, DEFAULT_ONBOARDING } from "@/lib/settings/persistence";

// AuthContext is consumed by FirstVisitOnboardingModal. Provide a controllable stub.
const mockUseAuth = vi.fn(() => ({ user: null as unknown, loading: false }));
vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => mockUseAuth(),
}));

// useAppLocale is consumed by MachineTranslationBanner inside the modal.
// Default to "en" so the banner self-hides in English tests; individual tests
// that need non-English override this.
vi.mock("@/lib/i18n/useAppLocale", () => ({
  useAppLocale: vi.fn(() => "en"),
}));

import { useAppLocale } from "@/lib/i18n/useAppLocale";

// jsdom on this Node version does not ship localStorage out of the box, so
// the component test provides its own stub (same pattern as deleteAccount-local.test.tsx).
function makeLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => Array.from(store.keys())[i] ?? null,
    removeItem: (k) => { store.delete(k); },
    setItem: (k, v) => { store.set(k, String(v)); },
  };
}

describe("FirstVisitOnboardingModal", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      value: makeLocalStorage(),
      configurable: true,
      writable: true,
    });
    // window.dispatchEvent is called by saveSettings - ensure it exists in jsdom.
    if (!window.dispatchEvent) {
      Object.defineProperty(window, "dispatchEvent", {
        value: vi.fn(),
        configurable: true,
        writable: true,
      });
    }
    // Reset locale and auth mocks to English guest for each test.
    vi.mocked(useAppLocale).mockReturnValue("en");
    mockUseAuth.mockReturnValue({ user: null, loading: false });
  });

  afterEach(() => {
    delete (window as unknown as { localStorage?: unknown }).localStorage;
  });

  it("opens on a fresh visit (flag absent)", async () => {
    renderWithIntl(<FirstVisitOnboardingModal />);
    // After useEffect runs the modal should appear.
    expect(
      await screen.findByRole("dialog", { name: /welcome to pok[eé] memory/i }),
    ).toBeInTheDocument();
  });

  it("waits until auth resolves before opening so the guest-storage section never shifts the dialog (zero CLS)", async () => {
    mockUseAuth.mockReturnValue({ user: null, loading: true });
    const { rerender } = renderWithIntl(<FirstVisitOnboardingModal />);

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    mockUseAuth.mockReturnValue({ user: null, loading: false });
    rerender(<FirstVisitOnboardingModal />);

    expect(
      await screen.findByRole("dialog", { name: /welcome to pok[eé] memory/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/clear your browser data or switch devices/i)).toBeInTheDocument();
  });

  it("renders grading guidance content", async () => {
    renderWithIntl(<FirstVisitOnboardingModal />);
    await screen.findByRole("dialog", { name: /welcome to pok[eé] memory/i });
    // "Again" appears as part of the grading list item text.
    expect(screen.getAllByText(/again/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/be honest when you grade/i)).toBeInTheDocument();
  });

  it("closes and persists flag when the Get started button is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<FirstVisitOnboardingModal />);
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: /get started/i }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const settings = loadSettings();
    expect(settings.onboarding.firstVisitOnboardingDismissed).toBe(true);
  });

  it("closes and persists flag when the X button is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<FirstVisitOnboardingModal />);
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: /close welcome guide/i }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const settings = loadSettings();
    expect(settings.onboarding.firstVisitOnboardingDismissed).toBe(true);
  });

  it("does not open when firstVisitOnboardingDismissed is already true", async () => {
    // Pre-seed the flag as dismissed.
    const current = loadSettings();
    saveSettings({
      ...current,
      onboarding: { ...DEFAULT_ONBOARDING, firstVisitOnboardingDismissed: true },
    });

    renderWithIntl(<FirstVisitOnboardingModal />);

    // Give React time to run effects.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("calls onDismiss callback when closed", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    renderWithIntl(<FirstVisitOnboardingModal onDismiss={onDismiss} />);
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: /get started/i }));

    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("re-opens after Settings resets DEFAULT_ONBOARDING", async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithIntl(<FirstVisitOnboardingModal />);
    await screen.findByRole("dialog");

    // Dismiss it.
    await user.click(screen.getByRole("button", { name: /get started/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Simulate the Settings "Show onboarding again" reset.
    act(() => {
      const current = loadSettings();
      saveSettings({ ...current, onboarding: { ...DEFAULT_ONBOARDING } });
    });

    // Re-render; the SETTINGS_SAVED_EVENT listener should pick up the change.
    rerender(<FirstVisitOnboardingModal />);

    expect(
      await screen.findByRole("dialog", { name: /welcome to pok[eé] memory/i }),
    ).toBeInTheDocument();
  });

  describe("keyboard interaction", () => {
    it("Escape key dismisses the modal and persists the flag", async () => {
      renderWithIntl(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");

      act(() => {
        fireEvent.keyDown(document, { key: "Escape" });
      });

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      const settings = loadSettings();
      expect(settings.onboarding.firstVisitOnboardingDismissed).toBe(true);
    });

    it("sets scroll-lock on open and restores overflow on dismiss", async () => {
      const user = userEvent.setup();
      renderWithIntl(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");

      expect(document.body.style.overflow).toBe("hidden");

      await user.click(screen.getByRole("button", { name: /get started/i }));

      // overflow is restored to whatever it was before open (empty string when unset).
      expect(document.body.style.overflow).not.toBe("hidden");
    });

    it("Tab cycling stays within the modal", async () => {
      const user = userEvent.setup();
      renderWithIntl(<FirstVisitOnboardingModal />);
      const dialog = await screen.findByRole("dialog");

      // Collect focusable elements inside the dialog.
      const focusable = dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      expect(focusable.length).toBeGreaterThan(1);

      // Start at first element (close button receives initial focus).
      focusable[0].focus();

      // Tab through all elements; focus must stay inside the dialog.
      for (let i = 1; i < focusable.length; i++) {
        await user.tab();
        expect(dialog.contains(document.activeElement)).toBe(true);
      }

      // One more Tab from the last element wraps to the first.
      await user.tab();
      expect(document.activeElement).toBe(focusable[0]);
    });
  });

  describe("i18n: Japanese locale", () => {
    beforeEach(() => {
      vi.mocked(useAppLocale).mockReturnValue("ja");
    });

    it("renders the welcome heading in Japanese", async () => {
      renderJa(<FirstVisitOnboardingModal />);
      // The ja catalogue key onboarding.welcomeHeading is "Poké Memory へようこそ".
      expect(
        await screen.findByRole("dialog", { name: /poké memory へようこそ/i }),
      ).toBeInTheDocument();
    });

    it("renders the close button aria-label in Japanese", async () => {
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // ja catalogue: onboarding.closeAriaLabel = "このガイドを閉じる"
      expect(
        screen.getByRole("button", { name: /このガイドを閉じる/ }),
      ).toBeInTheDocument();
    });

    it("renders the Get started button in Japanese", async () => {
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // ja catalogue: onboarding.getStarted = "はじめる"
      expect(
        screen.getByRole("button", { name: /はじめる/ }),
      ).toBeInTheDocument();
    });
  });

  // ---------------------------------------------------------------------------
  // Locale coverage for the three reworded keys (#1431).
  // Each test picks a distinctive word/phrase from the updated translation so
  // that a mis-wired or stale catalogue value would fail visibly.
  // ---------------------------------------------------------------------------

  describe("i18n locale coverage: intro (#1431)", () => {
    it("en: renders plain-English intro (no 'spaced repetition' jargon)", async () => {
      renderWithIntl(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // New en intro contains "longer the gap before it comes back" - distinctive phrase.
      expect(screen.getByText(/longer the gap before it comes back/i)).toBeInTheDocument();
    });

    it("ja: renders updated intro in Japanese (no 間隔反復 jargon)", async () => {
      vi.mocked(useAppLocale).mockReturnValue("ja");
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // ja intro now starts with "すべての Pokémon の名前と進化を覚えましょう"
      // Distinctive word: 間隔が長くなります (gap grows)
      expect(screen.getByText(/間隔が長くなります/)).toBeInTheDocument();
    });

    it("zh-Hans: renders updated intro in Simplified Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hans");
      renderZhHans(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Distinctive phrase from zh-Hans intro: 间隔就越长
      expect(screen.getByText(/间隔就越长/)).toBeInTheDocument();
    });

    it("zh-Hant: renders updated intro in Traditional Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hant");
      renderZhHant(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Distinctive phrase from zh-Hant intro: 間隔就越長
      expect(screen.getByText(/間隔就越長/)).toBeInTheDocument();
    });
  });

  describe("i18n locale coverage: guestStorage.body (#1431, updated #1668)", () => {
    it("en: renders updated guest storage body (loss-aversion copy)", async () => {
      renderWithIntl(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Updated in #1668: lead with the loss-aversion constraint.
      expect(screen.getByText(/clear your browser data or switch devices/i)).toBeInTheDocument();
    });

    it("ja: renders updated guest storage body in Japanese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("ja");
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // ja guestStorage.body distinctive phrase (updated #1668)
      expect(screen.getByText(/ブラウザのデータを削除したり別のデバイスに切り替えると/)).toBeInTheDocument();
    });

    it("zh-Hans: renders updated guest storage body in Simplified Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hans");
      renderZhHans(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Distinctive phrase from zh-Hans guestStorage.body (updated #1668)
      expect(screen.getByText(/清除浏览器数据或切换设备后/)).toBeInTheDocument();
    });

    it("zh-Hant: renders updated guest storage body in Traditional Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hant");
      renderZhHant(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Distinctive phrase from zh-Hant guestStorage.body (updated #1668)
      expect(screen.getByText(/清除瀏覽器資料或切換裝置後/)).toBeInTheDocument();
    });
  });

  describe("i18n locale coverage: honestGradeNote (#1431)", () => {
    it("en: renders honest-grade note in English", async () => {
      renderWithIntl(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      expect(screen.getByText(/be honest when you grade/i)).toBeInTheDocument();
    });

    it("ja: renders honest-grade note in Japanese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("ja");
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Distinctive phrase from ja honestGradeNote: 正直に答えること
      expect(screen.getByText(/正直に答えること/)).toBeInTheDocument();
    });

    it("zh-Hans: renders honest-grade note in Simplified Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hans");
      renderZhHans(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Distinctive phrase from zh-Hans honestGradeNote: 如实作答
      expect(screen.getByText(/如实作答/)).toBeInTheDocument();
    });

    it("zh-Hant: renders honest-grade note in Traditional Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hant");
      renderZhHant(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // Distinctive phrase from zh-Hant honestGradeNote: 如實作答
      expect(screen.getByText(/如實作答/)).toBeInTheDocument();
    });
  });

  describe("i18n locale coverage: addingSound.pronunciationNote (#1536)", () => {
    it("en: renders pronunciation note in English", async () => {
      renderWithIntl(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      expect(screen.getByText(/AI-generated and still improving/i)).toBeInTheDocument();
    });

    it("ja: renders pronunciation note in Japanese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("ja");
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      expect(screen.getByText(/AI生成/)).toBeInTheDocument();
    });

    it("zh-Hans: renders pronunciation note in Simplified Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hans");
      renderZhHans(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      expect(screen.getByText(/AI 生成的音频/)).toBeInTheDocument();
    });

    it("zh-Hant: renders pronunciation note in Traditional Chinese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("zh-Hant");
      renderZhHant(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      expect(screen.getByText(/AI 生成的音訊/)).toBeInTheDocument();
    });
  });

  describe("MachineTranslationBanner inside modal", () => {
    it("banner is absent when locale is English", async () => {
      vi.mocked(useAppLocale).mockReturnValue("en");
      renderWithIntl(<FirstVisitOnboardingModal />, { locale: "en" });
      await screen.findByRole("dialog");
      // Banner self-hides for en locale - no role="note" element.
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
    });

    it("banner is present inside the modal when locale is Japanese", async () => {
      vi.mocked(useAppLocale).mockReturnValue("ja");
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");
      // After the banner's useEffect fires (dismissed === false), the note renders.
      // The dialog is the container - confirm the note is inside the DOM.
      expect(await screen.findByRole("note")).toBeInTheDocument();
    });

    it("banner is absent when locale is Japanese and the dismissed flag is set", async () => {
      // Pre-seed the per-locale dismissed flag in localStorage.
      window.localStorage.setItem("poke-memory:mt-banner-dismissed:ja", "1");

      vi.mocked(useAppLocale).mockReturnValue("ja");
      renderJa(<FirstVisitOnboardingModal />);
      await screen.findByRole("dialog");

      // Give the banner's useEffect time to read localStorage and update state.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });

      // Banner must be absent - dismissed flag is set.
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
    });
  });
});

describe("FirstVisitOnboardingModal - three-step card", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      value: makeLocalStorage(),
      configurable: true,
      writable: true,
    });
    vi.mocked(useAppLocale).mockReturnValue("en");
    mockUseAuth.mockReturnValue({ user: null, loading: false });
  });

  it("shows see, reveal and grade steps with a dot per grade", async () => {
    renderWithIntl(<FirstVisitOnboardingModal />);
    const dialog = await screen.findByRole("dialog");
    expect(screen.getByText("See a Pokémon")).toBeInTheDocument();
    expect(screen.getByText("Say its name, then reveal")).toBeInTheDocument();
    for (const grade of ["again", "hard", "good", "easy"]) {
      expect(dialog.querySelector(`.bg-grade-${grade}`)).not.toBeNull();
    }
  });

  it("closes and persists the flag from the audio settings link", async () => {
    renderWithIntl(<FirstVisitOnboardingModal />);
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("link", { name: /open audio settings/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(loadSettings().onboarding.firstVisitOnboardingDismissed).toBe(true);
  });

  it("omits the guest storage section for a signed-in user", async () => {
    mockUseAuth.mockReturnValue({ user: { id: "u" }, loading: false });
    renderWithIntl(<FirstVisitOnboardingModal />);
    await screen.findByRole("dialog");
    expect(
      screen.queryByText(/clear your browser data or switch devices/i),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["ja", renderJa, "名前を言ってから答えを表示"],
    ["zh-Hans", renderZhHans, "先说出名字，再揭晓答案"],
    ["zh-Hant", renderZhHant, "先說出名字，再揭曉答案"],
  ] as const)("localises the steps in %s", async (locale, renderLocale, copy) => {
    vi.mocked(useAppLocale).mockReturnValue(locale);
    renderLocale(<FirstVisitOnboardingModal />);
    expect(await screen.findByText(copy)).toBeInTheDocument();
  });
});
