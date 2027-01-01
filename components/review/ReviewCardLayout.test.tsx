import { describe, it, expect, vi } from "vitest";
import { UndoButton, ReviewCardLayout } from "@/components/review/ReviewCardLayout";
import {
  renderWithIntl,
  renderJa,
  screen,
} from "@/components/test-utils/renderWithIntl";

// ---------------------------------------------------------------------------
// UndoButton
// ---------------------------------------------------------------------------

describe("UndoButton", () => {
  it("renders the undo label in English", () => {
    renderWithIntl(<UndoButton onClick={() => {}} />);

    // Visible text: "Undo last grade (⌘Z)"
    expect(screen.getByText(/undo last grade/i)).toBeInTheDocument();
    // Accessible name: "Undo last grade"
    expect(
      screen.getByRole("button", { name: /undo last grade/i }),
    ).toBeInTheDocument();
  });

  it("calls onClick when the undo button is clicked", async () => {
    const onClick = vi.fn();
    const { getByRole } = renderWithIntl(<UndoButton onClick={onClick} />);

    getByRole("button", { name: /undo last grade/i }).click();

    expect(onClick).toHaveBeenCalledOnce();
  });

  it("renders the undo label in Japanese", () => {
    // ja.json: undoLastGrade = "最後の採点を取り消す (⌘Z)"
    //          undoLastGradeAriaLabel = "最後の採点を取り消す"
    renderJa(<UndoButton onClick={() => {}} />);

    expect(screen.getByText(/最後の採点を取り消す/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "最後の採点を取り消す" }),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// ReviewCardLayout - out-of-scope hint
// ---------------------------------------------------------------------------

describe("ReviewCardLayout - out-of-scope hint", () => {
  const baseProps = {
    variant: "flip" as const,
    cardRegion: <div>card</div>,
    showOutOfScopeHint: false,
    queueCounts: { newCount: 0, learningCount: 0, reviewCount: 0 },
    hasUndoSnapshot: false,
    onUndo: () => {},
  };

  it("does NOT render the out-of-scope hint when showOutOfScopeHint is false", () => {
    renderWithIntl(<ReviewCardLayout {...baseProps} showOutOfScopeHint={false} />);

    // The out-of-scope hint text should not appear.
    expect(screen.queryByText(/finishing an in-progress card/i)).not.toBeInTheDocument();
  });

  it("renders the out-of-scope hint when showOutOfScopeHint is true", () => {
    renderWithIntl(<ReviewCardLayout {...baseProps} showOutOfScopeHint={true} />);

    expect(screen.getByText(/finishing an in-progress card/i)).toBeInTheDocument();
  });

  it("renders the out-of-scope hint in Japanese", () => {
    // ja.json: outOfScopeHint = "進行中のカードを仕上げています"
    renderJa(<ReviewCardLayout {...baseProps} showOutOfScopeHint={true} />);

    expect(screen.getByText("進行中のカードを仕上げています")).toBeInTheDocument();
  });
});

describe("UndoButton hit target", () => {
  it("is at least 44px in both directions", () => {
    renderWithIntl(<UndoButton onClick={vi.fn()} />);
    expect(screen.getByRole("button")).toHaveClass("min-h-11", "min-w-11");
  });
});

describe("ReviewCardLayout - countdown floatingNotices (#2346)", () => {
  it("renders floatingNotices in-flow above the countdown region rather than inside the floating overlay", () => {
    const topStack = document.createElement("div");
    topStack.id = "floating-top-stack";
    document.body.appendChild(topStack);

    try {
      renderWithIntl(
        <ReviewCardLayout
          variant="countdown"
          floatingNotices={<div role="alert">Storage full</div>}
          cardRegion={<div>countdown</div>}
          showOutOfScopeHint={false}
          queueCounts={{ newCount: 0, learningCount: 1, reviewCount: 0 }}
          hasUndoSnapshot={false}
          onUndo={() => {}}
        />,
      );

      const alert = screen.getByRole("alert");
      const countdown = screen.getByText("countdown");
      expect(alert).toHaveTextContent("Storage full");
      expect(topStack.contains(alert)).toBe(false);
      expect(
        alert.compareDocumentPosition(countdown) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    } finally {
      topStack.remove();
    }
  });
});
