import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent } from "@testing-library/react";
import { renderWithIntl, renderJa, screen } from "@/components/test-utils/renderWithIntl";
import { MilestoneShareButton } from "./MilestoneShareButton";
import type { Milestone } from "@/lib/journey/milestones";

// Mock the image generator - canvas is not available in jsdom.
vi.mock("@/lib/share/generateShareImage", () => ({
  generateMilestoneShareImage: vi.fn().mockResolvedValue(null),
}));

import { generateMilestoneShareImage } from "@/lib/share/generateShareImage";

const { mockSharePartner } = vi.hoisted(() => ({
  mockSharePartner: { value: undefined as undefined | { spriteUrl: string; name: string; silhouette: boolean } },
}));
vi.mock("@/components/favourite/useSharePartner", () => ({
  useSharePartner: () => mockSharePartner.value,
}));

// ---------------------------------------------------------------------------
// Fixtures - the structured Milestone shape produced by detectTopMilestone.
// All user-facing strings are rendered by the component via the catalogue.
// ---------------------------------------------------------------------------

const countMilestone: Milestone = {
  id: "mastery-100",
  kind: "mastery-count",
  threshold: 100,
};

const genMilestone: Milestone = {
  id: "gen-1-complete",
  kind: "gen-complete",
  gen: 1,
};

const allMasteredMilestone: Milestone = {
  id: "all-mastered",
  kind: "all-mastered",
};

// Expected en copy for the count milestone (kept in one place for reuse).
const COUNT_LABEL_EN = "Milestone reached: 100 Pokémon mastered!";
const COUNT_SHARE_TEXT_EN =
  "I've passed the 100 Pokémon mastered milestone in Poké Memory! 🌟 https://pokememory.com";

// ---------------------------------------------------------------------------
// Null guard
// ---------------------------------------------------------------------------

describe("MilestoneShareButton - null prop", () => {
  it("renders nothing when milestone is null", () => {
    const { container } = renderWithIntl(<MilestoneShareButton milestone={null} />);
    expect(container.firstChild).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

describe("MilestoneShareButton - rendering", () => {
  it("frames the mastery-count banner as a crossed achievement, not a live count (#1933)", () => {
    // Scenario: the live count (e.g. 137, shown by the mastery pill) exceeds
    // the crossed threshold (100). The banner must read as an achievement, so
    // the bare threshold string that read as a wrong live stat must be gone.
    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    expect(screen.getByText(COUNT_LABEL_EN)).toBeInTheDocument();
    expect(screen.queryByText("100 Pokémon mastered")).toBeNull();
  });

  it("shows the gen-complete label for a generation milestone", () => {
    renderWithIntl(<MilestoneShareButton milestone={genMilestone} />);
    expect(screen.getByText("Generation I complete!")).toBeInTheDocument();
  });

  it("shows the 'all mastered' label", () => {
    renderWithIntl(<MilestoneShareButton milestone={allMasteredMilestone} />);
    expect(screen.getByText("You've mastered all Pokémon!")).toBeInTheDocument();
  });

  it("renders a Share button with an accessible label", () => {
    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    const btn = screen.getByRole("button", {
      name: /Share milestone: Milestone reached: 100 Pokémon mastered/i,
    });
    expect(btn).toBeInTheDocument();
  });

  it("renders the milestone banner data-testid", () => {
    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    expect(screen.getByTestId("milestone-share-banner")).toBeInTheDocument();
  });

  it("does not render a status message initially", () => {
    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Clipboard fallback
//
// jsdom does not implement navigator.share or navigator.clipboard by default.
// The component falls through to the clipboard path when share is absent.
// We use fake timers + fireEvent.click (not userEvent) to keep full control.
// ---------------------------------------------------------------------------

describe("MilestoneShareButton - clipboard fallback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    // Remove any clipboard property we patched.
    try {
      Object.defineProperty(navigator, "clipboard", {
        value: undefined,
        configurable: true,
      });
    } catch {
      // ignore - may not be configurable on some jsdom versions
    }
  });

  it("shows 'Copied to clipboard' after a successful clipboard write", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    expect(writeText).toHaveBeenCalledWith(COUNT_SHARE_TEXT_EN);
    expect(screen.getByText("Copied to clipboard")).toBeInTheDocument();

    // After 2 s the confirmation message resets.
    await act(async () => {
      vi.advanceTimersByTime(2001);
    });
    expect(screen.queryByText("Copied to clipboard")).toBeNull();
  });

  it("shows an error message when navigator.clipboard is unavailable", async () => {
    // jsdom: navigator.clipboard is undefined by default.
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    expect(screen.getByText(/Couldn't copy/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Web Share API file path (Path 1)
// ---------------------------------------------------------------------------

describe("MilestoneShareButton - Web Share API file path", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    // Remove navigator properties set via Object.defineProperty.
    for (const prop of ["canShare", "share", "clipboard"] as const) {
      try {
        Object.defineProperty(navigator, prop, {
          value: undefined,
          configurable: true,
          writable: true,
        });
      } catch {
        // ignore - may not be configurable on all jsdom versions
      }
    }
  });

  it("calls navigator.share with a File when canShare({ files }) returns true", async () => {
    const mockBlob = new Blob(["png"], { type: "image/png" });
    vi.mocked(generateMilestoneShareImage).mockResolvedValueOnce(mockBlob);

    const shareFn = vi.fn().mockResolvedValue(undefined);
    const canShareFn = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "canShare", {
      value: canShareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "share", {
      value: shareFn,
      configurable: true,
      writable: true,
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    expect(shareFn).toHaveBeenCalledOnce();
    const arg = shareFn.mock.calls[0][0] as { files?: File[] };
    expect(Array.isArray(arg.files)).toBe(true);
    expect(arg.files![0]).toBeInstanceOf(File);
    expect(arg.files![0].name).toBe("poke-memory.png");
    // The image generator receives pre-rendered hero strings (threshold as the
    // hero number, localised disc label), not raw catalogue-bypassing labels.
    // No favourite set, so no partner (#2187).
    expect(vi.mocked(generateMilestoneShareImage)).toHaveBeenCalledWith(
      { heroNumber: "100", heroLabel: "Pokémon mastered" },
      undefined,
    );
    // No status message because share succeeded.
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does NOT open a second share sheet when the user dismisses Path 1 (AbortError)", async () => {
    const mockBlob = new Blob(["png"], { type: "image/png" });
    vi.mocked(generateMilestoneShareImage).mockResolvedValueOnce(mockBlob);

    const abortError = new DOMException("Share cancelled", "AbortError");
    const shareFn = vi.fn().mockRejectedValue(abortError);
    const canShareFn = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "canShare", {
      value: canShareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "share", {
      value: shareFn,
      configurable: true,
      writable: true,
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    // share was called exactly once (Path 1 only) and no second sheet was opened.
    expect(shareFn).toHaveBeenCalledOnce();
    // No status shown - treated as a user cancellation, not an error.
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("falls back to text share when canShare({ files }) returns false", async () => {
    const shareFn = vi.fn().mockResolvedValue(undefined);
    const canShareFn = vi.fn().mockReturnValue(false);
    Object.defineProperty(navigator, "canShare", {
      value: canShareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "share", {
      value: shareFn,
      configurable: true,
      writable: true,
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    // share called with text, not files.
    expect(shareFn).toHaveBeenCalledOnce();
    const arg = shareFn.mock.calls[0][0] as { text?: string; files?: File[] };
    expect(arg.text).toBe(COUNT_SHARE_TEXT_EN);
    expect(arg.files).toBeUndefined();
  });

  it("does NOT download the PNG or copy text when the user dismisses the text share sheet (AbortError) with an image (#2340)", async () => {
    const mockBlob = new Blob(["png"], { type: "image/png" });
    vi.mocked(generateMilestoneShareImage).mockResolvedValueOnce(mockBlob);

    const abortError = new DOMException("Share cancelled", "AbortError");
    const shareFn = vi.fn().mockRejectedValue(abortError);
    const canShareFn = vi.fn().mockReturnValue(false);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const createObjectURL = vi.fn().mockReturnValue("blob:mock-url");
    Object.defineProperty(navigator, "canShare", {
      value: canShareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "share", {
      value: shareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });

    const anchorClickFn = vi.fn();
    const mockAnchor = { href: "", download: "", click: anchorClickFn } as unknown as HTMLAnchorElement;
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") return mockAnchor;
      return realCreateElement(tag);
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    expect(shareFn).toHaveBeenCalledOnce();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(anchorClickFn).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does NOT copy to clipboard when the user dismisses the text share sheet (AbortError) without an image (#2340)", async () => {
    const abortError = new DOMException("Share cancelled", "AbortError");
    const shareFn = vi.fn().mockRejectedValue(abortError);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      value: shareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    expect(shareFn).toHaveBeenCalledOnce();
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("still falls back to PNG download when the text share sheet rejects with a non-AbortError (#2340)", async () => {
    const mockBlob = new Blob(["png"], { type: "image/png" });
    vi.mocked(generateMilestoneShareImage).mockResolvedValueOnce(mockBlob);

    const notAllowed = new DOMException("Not allowed", "NotAllowedError");
    const shareFn = vi.fn().mockRejectedValue(notAllowed);
    const canShareFn = vi.fn().mockReturnValue(false);
    const createObjectURL = vi.fn().mockReturnValue("blob:mock-url");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(navigator, "canShare", {
      value: canShareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "share", {
      value: shareFn,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    const anchorClickFn = vi.fn();
    const mockAnchor = { href: "", download: "", click: anchorClickFn } as unknown as HTMLAnchorElement;
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") return mockAnchor;
      return realCreateElement(tag);
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    expect(shareFn).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledWith(mockBlob);
    expect(anchorClickFn).toHaveBeenCalledOnce();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// PNG download fallback (Path 3)
// ---------------------------------------------------------------------------

describe("MilestoneShareButton - PNG download fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("triggers a PNG download when the image rendered but Share API is absent", async () => {
    const mockBlob = new Blob(["png"], { type: "image/png" });
    vi.mocked(generateMilestoneShareImage).mockResolvedValueOnce(mockBlob);

    // No navigator.share or navigator.canShare - fall through to Path 3.
    const mockUrl = "blob:mock-url";
    const createObjectURL = vi.fn().mockReturnValue(mockUrl);
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    const anchorClickFn = vi.fn();
    const mockAnchor = {
      href: "",
      download: "",
      click: anchorClickFn,
    } as unknown as HTMLAnchorElement;
    // Save the real createElement before wrapping so the fallback does not
    // recurse infinitely into the spy.
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") return mockAnchor;
      return realCreateElement(tag);
    });

    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });

    expect(createObjectURL).toHaveBeenCalledWith(mockBlob);
    expect(mockAnchor.download).toBe("poke-memory.png");
    expect(anchorClickFn).toHaveBeenCalledOnce();
    // No status message on a successful download.
    expect(screen.queryByRole("status")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Locale coverage (mandatory per AGENTS.md - #1393)
// ---------------------------------------------------------------------------

describe("MilestoneShareButton - Japanese locale (#1393)", () => {
  it("renders the Japanese Share button label in ja locale", () => {
    renderJa(<MilestoneShareButton milestone={countMilestone} />);
    // ja journey.milestoneShare.share = "シェア"
    expect(screen.getByRole("button", { name: /シェア/ })).toBeInTheDocument();
  });

  it("renders the Japanese aria-label on the Share button in ja locale", () => {
    renderJa(<MilestoneShareButton milestone={countMilestone} />);
    // ja journey.milestoneShare.shareAriaLabel = "マイルストーンをシェア: {label}"
    expect(
      screen.getByRole("button", { name: /マイルストーンをシェア/ }),
    ).toBeInTheDocument();
  });
});

describe("MilestoneShareButton - partner (#2187)", () => {
  it("Mastered partner: passes the partner to the milestone image", async () => {
    mockSharePartner.value = { spriteUrl: "/sprites/pokemon/webp/94/192.webp", name: "Gengar", silhouette: false };
    renderWithIntl(<MilestoneShareButton milestone={countMilestone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Share milestone/i }));
    });
    expect(vi.mocked(generateMilestoneShareImage)).toHaveBeenLastCalledWith(
      { heroNumber: "100", heroLabel: "Pokémon mastered" },
      mockSharePartner.value,
    );
    mockSharePartner.value = undefined;
  });
});
