/**
 * FeedbackModal component tests (#1622)
 *
 * Covers:
 * - Renders correctly (form fields, privacy notice visible)
 * - Category is required (submit disabled without category)
 * - Character counter updates and caps at 2000
 * - Submit POSTs the correct payload (category, message, page=pathname, appVersion)
 * - Success state replaces the form on 200
 * - Error state shows inline + retry on failure, does NOT close the modal
 * - Cmd/Ctrl+Enter submits from textarea
 * - Privacy notice is present
 * - Works for guest AND authenticated (component is auth-agnostic)
 * - Locale coverage: en, ja, zh-Hans, zh-Hant
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import {
  renderWithIntl,
  renderJa,
  renderZhHans,
  renderZhHant,
  screen,
  fireEvent,
  waitFor,
} from "@/components/test-utils/renderWithIntl";
import { FeedbackModal } from "./FeedbackModal";

// --- Fetch mock helpers -------------------------------------------------------

function mockFetchOk() {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(JSON.stringify({ ok: true }), { status: 200 }),
  );
}

function mockFetchFail() {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(JSON.stringify({ ok: false }), { status: 500 }),
  );
}

function mockFetchNetworkError() {
  vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
    new Error("Network error"),
  );
}

// jsdom does not implement HTMLDialogElement.showModal / close. Polyfill
// them so the dialog mounts and its content is accessible (same pattern as
// DeleteAccountDialog.test.tsx).
function stubDialog() {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
}

// --- Setup -------------------------------------------------------------------

beforeEach(() => {
  stubDialog();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Helper to render the modal in the open state
function renderOpen() {
  return renderWithIntl(
    <FeedbackModal open={true} onClose={vi.fn()} />,
  );
}

// --- Basic render ------------------------------------------------------------

describe("FeedbackModal - renders correctly", () => {
  it("renders the category selector with all three options", () => {
    renderOpen();
    const categorySelect = screen.getByLabelText(/category/i);
    expect(categorySelect).toBeInTheDocument();
    // Scope to the category select to avoid matching the page selector's "Other" option.
    expect(categorySelect.querySelector('option[value="bug"]')).toBeInTheDocument();
    expect(categorySelect.querySelector('option[value="feature"]')).toBeInTheDocument();
    expect(categorySelect.querySelector('option[value="other"]')).toBeInTheDocument();
  });

  it("renders the page selector with blank default and all route options (#1847)", () => {
    renderOpen();
    const pageSelect = screen.getByLabelText(/which page/i);
    expect(pageSelect).toBeInTheDocument();
    // Blank default means no page is pre-selected.
    expect((pageSelect as HTMLSelectElement).value).toBe("");
    expect(pageSelect.querySelector('option[value=""]')).toBeInTheDocument();
    expect(pageSelect.querySelector('option[value="/"]')).toBeInTheDocument();
    expect(pageSelect.querySelector('option[value="/pokedex"]')).toBeInTheDocument();
    expect(pageSelect.querySelector('option[value="/pasture"]')).toBeInTheDocument();
    expect(pageSelect.querySelector('option[value="/stats"]')).toBeInTheDocument();
    expect(pageSelect.querySelector('option[value="/journey"]')).toBeInTheDocument();
    expect(pageSelect.querySelector('option[value="/settings"]')).toBeInTheDocument();
    expect(pageSelect.querySelector('option[value="other"]')).toBeInTheDocument();
  });

  it("renders the message textarea with a visible label", () => {
    renderOpen();
    expect(screen.getByLabelText(/message/i)).toBeInTheDocument();
  });

  it("renders the character counter at 0/2000 initially", () => {
    renderOpen();
    expect(screen.getByText(/0\/2[,\s]?000/)).toBeInTheDocument();
  });

  it("renders the privacy notice", () => {
    renderOpen();
    expect(
      screen.getByText(/please do not include personal information/i),
    ).toBeInTheDocument();
  });

  it("renders the Submit and Cancel buttons", () => {
    renderOpen();
    expect(screen.getByRole("button", { name: /^send$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
  });
});

// --- Category required -------------------------------------------------------

describe("FeedbackModal - category required", () => {
  it("Submit button is disabled when no category is selected", () => {
    renderOpen();
    const submitBtn = screen.getByRole("button", { name: /^send$/i });
    expect(submitBtn).toBeDisabled();
  });

  it("Submit button is disabled when category is set but message is empty", () => {
    renderOpen();
    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "bug" },
    });
    const submitBtn = screen.getByRole("button", { name: /^send$/i });
    expect(submitBtn).toBeDisabled();
  });

  it("Submit button is enabled when both category and message are filled", () => {
    renderOpen();
    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "bug" },
    });
    fireEvent.change(screen.getByLabelText(/message/i), {
      target: { value: "This is a bug" },
    });
    const submitBtn = screen.getByRole("button", { name: /^send$/i });
    expect(submitBtn).not.toBeDisabled();
  });
});

// --- Character counter -------------------------------------------------------

describe("FeedbackModal - character counter", () => {
  it("updates as the user types", () => {
    renderOpen();
    const textarea = screen.getByLabelText(/message/i);
    fireEvent.change(textarea, { target: { value: "Hello" } });
    expect(screen.getByText(/5\/2[,\s]?000/)).toBeInTheDocument();
  });

  it("disables submit when message exceeds 2000 chars", () => {
    renderOpen();
    const textarea = screen.getByLabelText(/message/i);
    const longMessage = "x".repeat(2001);
    fireEvent.change(textarea, { target: { value: longMessage } });
    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "bug" },
    });
    expect(screen.getByRole("button", { name: /^send$/i })).toBeDisabled();
  });
});

// --- Submit calls API with correct payload -----------------------------------

describe("FeedbackModal - submit payload", () => {
  it("POSTs null for page when the page selector is left blank (#1847)", async () => {
    mockFetchOk();
    renderOpen();

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "feature" },
    });
    fireEvent.change(screen.getByLabelText(/message/i), {
      target: { value: "Add dark mode" },
    });
    // Leave the page selector at the blank default.

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    });

    expect(fetch).toHaveBeenCalledOnce();
    const [url, options] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/feedback");
    expect(options.method).toBe("POST");
    const body = JSON.parse(options.body as string) as {
      category: string;
      message: string;
      page: string | null;
      appVersion?: string;
    };
    expect(body.category).toBe("feature");
    expect(body.message).toBe("Add dark mode");
    // No page selected: must be null (not "/settings"), so the bug-report email
    // does not show a constant meaningless pathname (#1847).
    expect(body.page).toBeNull();
  });

  it("POSTs the user-stated page when selected (#1847)", async () => {
    mockFetchOk();
    renderOpen();

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "bug" },
    });
    fireEvent.change(screen.getByLabelText(/message/i), {
      target: { value: "Bug on Pokédex" },
    });
    fireEvent.change(screen.getByLabelText(/which page/i), {
      target: { value: "/pokedex" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    });

    expect(fetch).toHaveBeenCalledOnce();
    const [, options] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(options.body as string) as { page: string | null };
    expect(body.page).toBe("/pokedex");
  });

  it("includes appVersion in POST payload when env var is set", async () => {
    const original = process.env.NEXT_PUBLIC_APP_VERSION;
    process.env.NEXT_PUBLIC_APP_VERSION = "1.2.3";
    try {
      mockFetchOk();
      renderOpen();

      fireEvent.change(screen.getByLabelText(/category/i), {
        target: { value: "bug" },
      });
      fireEvent.change(screen.getByLabelText(/message/i), {
        target: { value: "Test version" },
      });

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
      });

      expect(fetch).toHaveBeenCalledOnce();
      const [, options] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
      const body = JSON.parse(options.body as string) as { appVersion?: string };
      expect(body.appVersion).toBe("1.2.3");
    } finally {
      process.env.NEXT_PUBLIC_APP_VERSION = original;
    }
  });
});

// --- Success state -----------------------------------------------------------

describe("FeedbackModal - success state", () => {
  it("shows confirmation message and hides form on 200 response", async () => {
    mockFetchOk();
    renderOpen();

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "bug" },
    });
    fireEvent.change(screen.getByLabelText(/message/i), {
      target: { value: "Found a bug" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    });

    // Form should be gone.
    expect(screen.queryByLabelText(/category/i)).not.toBeInTheDocument();
    // Success heading and body must be visible.
    expect(screen.getByText(/thank you/i)).toBeInTheDocument();
    expect(screen.getByText(/feedback has been received/i)).toBeInTheDocument();
    // Close button is shown.
    expect(screen.getByRole("button", { name: /close/i })).toBeInTheDocument();
  });
});

// --- Error state -------------------------------------------------------------

describe("FeedbackModal - error state", () => {
  it("shows inline error and keeps form open on 500 response", async () => {
    mockFetchFail();
    renderOpen();

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "other" },
    });
    fireEvent.change(screen.getByLabelText(/message/i), {
      target: { value: "Something" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    });

    // Error message must appear.
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/something went wrong/i);
    // Form must still be visible (modal stayed open).
    expect(screen.getByLabelText(/category/i)).toBeInTheDocument();
    // Submit button must be re-enabled so the user can retry.
    expect(screen.getByRole("button", { name: /^send$/i })).not.toBeDisabled();
  });

  it("shows error and keeps form open on network error", async () => {
    mockFetchNetworkError();
    renderOpen();

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "bug" },
    });
    fireEvent.change(screen.getByLabelText(/message/i), {
      target: { value: "Crash" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/category/i)).toBeInTheDocument();
  });
});

// --- Cmd/Ctrl+Enter submits --------------------------------------------------

describe("FeedbackModal - keyboard submit", () => {
  it("submits the form on Cmd+Enter from the textarea", async () => {
    mockFetchOk();
    renderOpen();

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "feature" },
    });
    const textarea = screen.getByLabelText(/message/i);
    fireEvent.change(textarea, { target: { value: "Keyboard shortcut test" } });

    await act(async () => {
      fireEvent.keyDown(textarea, { key: "Enter", metaKey: true });
    });

    expect(fetch).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.getByText(/thank you/i)).toBeInTheDocument();
    });
  });

  it("submits the form on Ctrl+Enter from the textarea", async () => {
    mockFetchOk();
    renderOpen();

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "bug" },
    });
    const textarea = screen.getByLabelText(/message/i);
    fireEvent.change(textarea, { target: { value: "Ctrl+Enter test" } });

    await act(async () => {
      fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    });

    expect(fetch).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.getByText(/thank you/i)).toBeInTheDocument();
    });
  });
});

// --- Guest / auth agnostic ---------------------------------------------------

describe("FeedbackModal - guest and auth agnostic", () => {
  it("renders and submits without any auth context (guest mode)", async () => {
    mockFetchOk();
    // No auth provider needed; the component only calls fetch.
    renderWithIntl(<FeedbackModal open={true} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "other" },
    });
    fireEvent.change(screen.getByLabelText(/message/i), {
      target: { value: "Guest feedback" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    });

    await waitFor(() => {
      expect(screen.getByText(/thank you/i)).toBeInTheDocument();
    });
  });
});

// --- Locale coverage ---------------------------------------------------------

describe("FeedbackModal - locale coverage", () => {
  it("renders in Japanese (ja) with localised labels", () => {
    renderJa(<FeedbackModal open={true} onClose={vi.fn()} />);
    // Japanese submit button text.
    expect(screen.getByRole("button", { name: /送信/ })).toBeInTheDocument();
  });

  it("renders in Simplified Chinese (zh-Hans) with localised labels", () => {
    renderZhHans(<FeedbackModal open={true} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: /发送/ })).toBeInTheDocument();
  });

  it("renders in Traditional Chinese (zh-Hant) with localised labels", () => {
    renderZhHant(<FeedbackModal open={true} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: /傳送/ })).toBeInTheDocument();
  });

  it("renders the privacy notice in Japanese", () => {
    renderJa(<FeedbackModal open={true} onClose={vi.fn()} />);
    // Privacy notice should contain Japanese text about personal information.
    expect(screen.getByRole("note")).toBeInTheDocument();
    expect(screen.getByRole("note").textContent).toMatch(/個人情報/);
  });
});

describe("FeedbackModal - backdrop and mobile inputs", () => {
  function open() {
    const onClose = vi.fn();
    renderWithIntl(<FeedbackModal open onClose={onClose} />);
    const dialog = screen.getByRole("dialog");
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      left: 100,
      right: 200,
      top: 100,
      bottom: 200,
    } as DOMRect);
    return { onClose, dialog };
  }
  const outside = { clientX: 10, clientY: 10 };
  const inside = { clientX: 150, clientY: 150 };

  it("closes on a backdrop click", () => {
    const { onClose, dialog } = open();
    fireEvent.pointerDown(dialog, outside);
    fireEvent.click(dialog, outside);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays open for clicks on the panel padding or its content", () => {
    const { onClose, dialog } = open();
    fireEvent.pointerDown(dialog, inside);
    fireEvent.click(dialog, inside);
    fireEvent.pointerDown(screen.getByRole("textbox"), outside);
    fireEvent.click(screen.getByRole("textbox"), outside);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("stays open when a drag starts inside and ends on the backdrop", () => {
    const { onClose, dialog } = open();
    fireEvent.pointerDown(screen.getByRole("textbox"), inside);
    fireEvent.click(dialog, outside);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not announce the counter on each keystroke and uses 16px fields", () => {
    open();
    expect(screen.getByText("0/2,000")).not.toHaveAttribute("aria-live");
    expect(screen.getByRole("textbox").className).toContain("text-base");
    for (const select of screen.getAllByRole("combobox")) {
      expect(select.className).toContain("text-base");
    }
  });
});
