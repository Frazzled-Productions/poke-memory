import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { FirstVisitOnboardingModal } from "@/components/onboarding/FirstVisitOnboardingModal";
import { ReviewSession } from "@/components/review/ReviewSession";
import { PracticeSidebar } from "@/components/review/PracticeSidebar";
import { StreakBadge } from "@/components/review/StreakBadge";
import { PracticeH1 } from "@/components/practice/PracticeH1";

export const metadata: Metadata = {
  title: "Poké Memory - Learn every Pokémon",
  description:
    "Free spaced-repetition flashcards for learning all 1025 Pokémon names and evolutions. No sign-up required.",
};

async function AuthErrorBanner({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  // Any sign-in failure: Better Auth redirects OAuth errors to /?error=<code>.
  const { error } = await searchParams;
  if (!error) return null;
  const t = await getTranslations("practice");
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(3.75rem+env(safe-area-inset-top,0px))] z-40 flex justify-center px-4 md:top-[calc(6.25rem+env(safe-area-inset-top,0px))]">
      <div
        role="alert"
        className="pointer-events-auto w-full max-w-md rounded-xl border border-red-200 bg-red-50/95 px-4 py-3 text-sm text-red-700 shadow-lg backdrop-blur-sm dark:border-red-800 dark:bg-red-950/95 dark:text-red-300"
      >
        {t("signInFailed")}
      </div>
    </div>
  );
}

// Home stays synchronous and forwards searchParams to AuthErrorBanner - awaiting
// searchParams here would pull the suspend point up to the page root and break
// prerender under cacheComponents.
export default function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    /*
      On mobile the page must fill the available height between the top nav and
      the bottom nav without scrolling (#1087). The height chain is:
        body (h-[100lvh] overflow-hidden flex flex-col;
              md:h-auto md:min-h-[100svh] md:overflow-visible)  ← app-shell (#1801)
        → [data-scroll-region] (flex-1 overflow-hidden)         ← fit container (no scroll)
        → MobileNavPaddingWrapper
        → this div (flex-1 flex-col min-h-0)                    ← fills the gap
        → inner container → main → ReviewSession wrapper
      `min-h-0` prevents the flex child from overflowing its parent when the
      session content is taller than the available space (flex's default is
      min-height: auto which lets children overflow).
      On md+ (>= 768 px) the layout reverts to a scrollable centred column
      with `md:items-center md:py-16`. The breakpoint matches the body's own
      md: switch from the fixed app shell to document scroll; at sm: the body
      was still a fixed 100lvh box, so the extra 128 px of padding clipped the
      grade buttons off landscape phones (640-767 px wide).
    */
    <div className="flex flex-1 flex-col min-h-0 bg-background px-4 pt-2 md:items-center md:py-16">
      <Suspense fallback={null}>
        {/*
          AuthErrorBanner needs the full viewport width at the top - render it
          outside the constrained inner container so it can take `max-w-md`.
        */}
        <AuthErrorBanner searchParams={searchParams} />
      </Suspense>

      {/*
        At lg: the layout shifts to a three-column grid:
          - left gutter (empty, mirrors the sidebar width)
          - centre column: the card review session, constrained to md width
          - right column: the session-progress sidebar

        On mobile and tablet the grid collapses to a single column and the
        sidebar is hidden. The sidebar shows session-local counters only (grades
        reviewed today, accuracy, recent grade dots) - not mastery/completion
        state - so it is unaffected by the `pretendAllMastered` superuser flag.

        `flex-1 flex-col min-h-0` continues the height chain on mobile so that
        ReviewSession fills the remaining space and places grade buttons on screen.
        `lg:flex-none` releases the flex growth at the lg breakpoint where the
        three-column grid takes over.
      */}
      <div className="flex flex-1 flex-col min-h-0 w-full max-w-md lg:max-w-5xl lg:flex-none lg:grid lg:grid-cols-[1fr_min(448px,100%)_1fr] lg:gap-8 lg:items-start">
        {/* Left gutter - empty on lg+, keeps the card centred */}
        <div className="hidden lg:block" aria-hidden="true" />

        {/* Main review session - always visible */}
        <main className="flex flex-1 flex-col min-h-0 w-full lg:flex-none">
          {/*
            sr-only h1 for the Practice route (#1730 / #1729). The compact
            mobile layout has no visual title, but screen-reader users need a
            top-level heading. Placed first so the heading is the first thing
            announced when the page loads. PracticeH1 is a client component
            using useTranslations so it resolves synchronously from the app's
            intl context.
          */}
          <PracticeH1 />
          {/*
            First-visit onboarding modal (#1103). Renders as a fixed overlay;
            it reads its own persisted flag so no state is needed here.
            Rendered client-side only - no SSR flash because the component
            stays null until the flag is read from localStorage.
          */}
          <FirstVisitOnboardingModal />
          <StreakBadge />
          {/*
            Wrapper propagates the remaining height into ReviewSession on mobile
            so the grade buttons stay on screen without scrolling (#1087).
          */}
          <div className="flex flex-1 flex-col min-h-0">
            <ReviewSession />
          </div>
        </main>

        {/* Session progress sidebar - visible only at lg+, hidden on mobile/tablet */}
        <div className="hidden lg:block lg:pt-0">
          <div className="sticky top-6">
            <PracticeSidebar />
          </div>
        </div>
      </div>
    </div>
  );
}
