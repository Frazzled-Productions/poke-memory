/**
 * Smoke test for the Privacy Notice page (#1056, #1349, #1544).
 *
 * Server Components for static legal copy don't need branch coverage in the
 * usual sense, but the diff-coverage gate counts any added product line. The
 * Web Push section added for #1056 (lines 158-179) needs at least one render
 * assertion so those lines are instrumented.
 *
 * #1349: the English-only notice is controlled by resolveLocale(). The mock
 * below exercises both the "en" path (notice absent) and a non-"en" path
 * (notice present).
 *
 * #1544: ChildFriendlySummary is now an async server component. It is stubbed
 * here so the async render does not block or suspend in the jsdom environment.
 * ChildFriendlySummary.test.tsx carries the locale-coverage assertions;
 * this file keeps the page-level smoke tests.
 */

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

import PrivacyPage from "@/app/privacy/page";

// ---------------------------------------------------------------------------
// Stub ChildFriendlySummary - it is now async; stubbing avoids the suspended
// async component causing the page render to return an empty div. Locale
// rendering is asserted in components/privacy/ChildFriendlySummary.test.tsx.
// ---------------------------------------------------------------------------

vi.mock("@/components/privacy/ChildFriendlySummary", () => ({
  default: () => <section>Child-friendly summary (stub)</section>,
}));

// ---------------------------------------------------------------------------
// Mock resolveLocale so the server-component locale gate is testable.
// The default is "en" (authoritative locale - notice should be hidden).
// ---------------------------------------------------------------------------

vi.mock("@/i18n/request", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/i18n/request")>();
  return {
    ...mod,
    resolveLocale: vi.fn(async () => "en"),
  };
});

import { resolveLocale } from "@/i18n/request";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function renderPage() {
  const jsx = await PrivacyPage();
  render(jsx);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Privacy Notice page", () => {
  describe("English locale (default)", () => {
    it("renders the document heading", async () => {
      await renderPage();
      expect(
        screen.getByRole("heading", { level: 1, name: /privacy notice/i }),
      ).toBeTruthy();
    });

    it("renders the Web Push subscriptions section added for #1056", async () => {
      await renderPage();
      // The new sub-heading and the surrounding body copy that explains why we
      // store endpoint + p256dh + auth.
      expect(
        screen.getByRole("heading", {
          level: 3,
          name: /web push subscriptions/i,
        }),
      ).toBeTruthy();
      expect(
        screen.getByText(/a daily reminder when you have pok.mon cards due/i),
      ).toBeTruthy();
      // Mentions the table name push_subscriptions so the reader can map the
      // notice to the schema.
      expect(screen.getByText(/push_subscriptions/i)).toBeTruthy();
    });

    it("describes both notification types for #1950 and drops the stale single-notification wording", async () => {
      await renderPage();
      // The old wording claimed exactly one notification purpose; that is no
      // longer true now the streak reminder exists (#1950).
      expect(
        screen.queryByText(/for one purpose only: to send a single daily/i),
      ).toBeNull();
      expect(
        screen.getByText(/an additional late-day reminder if you have not yet reviewed/i),
      ).toBeTruthy();
      expect(
        screen.getByText(/never receive more than two notifications in a day/i),
      ).toBeTruthy();
      // The streak_days section now discloses the server-side read that
      // decides whether to send the streak reminder.
      expect(
        screen.getByText(/read server-side, late in your local day, to decide/i),
      ).toBeTruthy();
    });

    it("still renders the unchanged sections it already covered", async () => {
      await renderPage();
      // A handful of stable anchors that pre-date #1056; if these regress the
      // notice has been gutted by mistake.
      expect(
        screen.getByRole("heading", { level: 2, name: /data controller/i }),
      ).toBeTruthy();
      expect(
        screen.getByRole("heading", { level: 2, name: /right to complain/i }),
      ).toBeTruthy();
    });

    it("names the incorporated controller in section 1 (#1565)", async () => {
      await renderPage();
      // The controller section must identify the legal entity and company number
      // so users can exercise their UK-GDPR rights against the correct entity.
      const nameMatches = screen.getAllByText(/frazzled productions ltd/i);
      expect(nameMatches.length).toBeGreaterThan(0);
      const numberMatches = screen.getAllByText(/17258540/i);
      expect(numberMatches.length).toBeGreaterThan(0);
    });

    it("renders the registered office address in section 1 (#1565 Part A)", async () => {
      await renderPage();
      // The statutory trading disclosure must include the registered office
      // so data subjects can correspond with the correct legal address.
      const officeMatches = screen.getAllByText(/Shelton Street/i);
      expect(officeMatches.length).toBeGreaterThan(0);
    });

    it("renders the feedback submissions section added for #1623", async () => {
      await renderPage();
      // The new sub-heading describing feedback data collection.
      expect(
        screen.getByRole("heading", {
          level: 3,
          name: /feedback submissions/i,
        }),
      ).toBeTruthy();
      // Guest feedback is not linked to an identifiable account.
      expect(
        screen.getByText(/not linked to any identifiable account/i),
      ).toBeTruthy();
      // Feedback is not used for profiling or marketing.
      expect(
        screen.getByText(/not used for profiling or marketing/i),
      ).toBeTruthy();
    });

    it("says a bug report is emailed to our company mailbox through Resend, not posted to Discord (20 November 2026)", async () => {
      await renderPage();
      expect(
        screen.getByText(/automated notification email to our company\s+mailbox/i),
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/discord/i);
      // Section 6 lists Resend as the sub-processor that delivers it.
      expect(screen.getByRole("cell", { name: "Resend" })).toBeInTheDocument();
    });

    it("says how long the bug-report email is kept, in sections 3, 6 and 8", async () => {
      await renderPage();
      expect(
        screen.getByText(/we delete these emails 12 months after they arrive/i),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/each email is deleted from the mailbox 12 months/i),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/deleting your account does not remove it/i),
      ).toBeInTheDocument();
    });

    it("renders the feedback retention statement in section 8 (#1623)", async () => {
      await renderPage();
      expect(
        screen.getByText(/feedback submissions are retained for 12 months/i),
      ).toBeTruthy();
    });

    it("renders the feedback lawful basis row in section 5 (#1623)", async () => {
      await renderPage();
      expect(
        screen.getByText(/receive and act on feedback you submit voluntarily/i),
      ).toBeTruthy();
      expect(
        screen.getByText(/legitimate interest in improving the service and resolving/i),
      ).toBeTruthy();
    });

    it("mentions feedback cascade deletion in the erasure rights bullet (#1623)", async () => {
      await renderPage();
      expect(
        screen.getByText(/also permanently deletes any feedback submissions linked to it/i),
      ).toBeTruthy();
    });

    it("discloses that push subscriptions are deleted when you sign out on that device (#2477)", async () => {
      await renderPage();
      expect(
        screen.getByText(/when you sign out on that device/i),
      ).toBeInTheDocument();
    });

    it("shows the last updated date as 25 December 2026", async () => {
      await renderPage();
      expect(screen.getByText(/25 december 2026/i)).toBeTruthy();
    });

    it("names Cloudflare, not Supabase or Vercel, for hosting, data, backups and analytics (move-to-cloudflare)", async () => {
      await renderPage();
      const text = document.body.textContent ?? "";
      expect(text).not.toMatch(/supabase|vercel|row-level security/i);
      expect(screen.getByText("Cloudflare, Inc.")).toBeTruthy();
      expect(text).toMatch(/Cloudflare D1,\s+EU jurisdiction/);
      expect(text).toMatch(/Cloudflare R2, EU\s+jurisdiction/);
      expect(text).toMatch(/Backups are stored in the EU and kept for\s+90 days/);
      expect(text).toMatch(/Cloudflare Web Analytics counts page views in aggregate/);
      expect(text).toMatch(/We keep only a count per day for each combination/);
    });

    it("describes the server-side per-account check and our own OAuth handling", async () => {
      await renderPage();
      const text = document.body.textContent ?? "";
      expect(text).toMatch(/Every request is checked on our server, so each account can only\s+read and change its own rows\./);
      expect(text).toMatch(/The OAuth token exchange is handled by our own server\s+\(Better Auth\)/);
      expect(text).not.toMatch(/never sees the OAuth token/);
    });

    it("names the Better Auth session cookie as HTTP-only and strictly necessary", async () => {
      await renderPage();
      // On https (the live site) Better Auth adds the __Secure- prefix.
      expect(screen.getAllByText("__Secure-better-auth.session_token").length).toBe(2);
      expect(screen.queryByText("better-auth.session_token")).toBeNull();
      const cookies = document.getElementById("section-cookies")?.closest("section");
      expect(cookies?.textContent).toMatch(/HTTP-only session cookie/);
    });

    it("discloses that deleted data can remain in backups for up to 90 days", async () => {
      await renderPage();
      const retention = document.getElementById("section-retention")?.closest("section");
      expect(retention?.textContent).toMatch(/can remain in a backup for up\s+to 90 days after deletion/);
      expect(retention?.textContent).not.toMatch(/no\s+separate point-in-time backup/);
    });

    it("covers transfers: EU storage, nearest data centre, US company", async () => {
      await renderPage();
      const transfers = document.getElementById("section-transfers")?.closest("section");
      const text = transfers?.textContent ?? "";
      expect(text).toMatch(/Cloudflare stores our database and its backups in its EU\s+jurisdiction/);
      expect(text).toMatch(/Cloudflare, Inc\. is based in the United States/);
    });

    it("offers a complaints route to us before the ICO, with a 30-day acknowledgement", async () => {
      await renderPage();
      const section = document.getElementById("section-ico")?.closest("section");
      expect(section).toBeTruthy();
      const text = section?.textContent ?? "";
      expect(text).toMatch(/If you are unhappy with how we use your data, email privacy@pokememory\.com\./);
      expect(text).toMatch(/We will acknowledge your complaint within 30 days and try to resolve it\./);
      expect(text.indexOf("privacy@pokememory.com")).toBeLessThan(text.indexOf("ico.org.uk"));
    });

    it("lists Sentry as a sub-processor and discloses it applies to guests (#2103)", async () => {
      await renderPage();
      expect(
        screen.getByText(/Sentry \(Functional Software, Inc\.\)/),
      ).toBeTruthy();
      expect(
        screen.getByText(/Error and performance diagnostics \(all users\)/),
      ).toBeTruthy();
      expect(
        screen.getByText(/Error reports and performance traces held by Sentry are kept for 90 days/i),
      ).toBeTruthy();
      expect(
        screen.getByText(/Nothing about your cards is transmitted to any server we operate/i),
      ).toBeTruthy();
      expect(screen.getByText(/no progress or account data is sent to us/i)).toBeTruthy();
      expect(screen.getByText(/we do not send your card progress or review history/i)).toBeTruthy();
      expect(screen.getByText(/carry no identifier, so we usually cannot find or delete/i)).toBeTruthy();
      expect(screen.getByText(/EU-US Data Privacy Framework/i)).toBeTruthy();
    });

    it("states the ICO registration number in section 1 (#698)", async () => {
      await renderPage();
      // The controller section must disclose ICO registration so users can
      // verify controller status on the public register.
      expect(screen.getByText(/ZC165261/)).toBeTruthy();
      expect(
        screen.getByText(/registered with the information commissioner/i),
      ).toBeTruthy();
    });

    it("documents the username and password sign-in option (#1672)", async () => {
      await renderPage();
      expect(
        screen.getByText(/Signed-in mode \(GitHub, Google, or username and password\)/i),
      ).toBeTruthy();
      // The synthetic-internal-email explanation for username accounts.
      expect(
        screen.getByText(/synthetic internal email address that is not a real address/i),
      ).toBeTruthy();
    });

    it("does NOT show the English-only notice in the English locale", async () => {
      vi.mocked(resolveLocale).mockResolvedValueOnce("en");
      await renderPage();
      expect(
        screen.queryByText(/this privacy notice is written in english only/i),
      ).toBeNull();
    });
  });

  describe("Non-English locale", () => {
    it("shows the English-only notice when locale is Japanese", async () => {
      vi.mocked(resolveLocale).mockResolvedValueOnce("ja");
      await renderPage();
      expect(
        screen.getByText(/this privacy notice is written in english only/i),
      ).toBeTruthy();
    });

    it("shows the English-only notice when locale is Simplified Chinese", async () => {
      vi.mocked(resolveLocale).mockResolvedValueOnce("zh-Hans");
      await renderPage();
      expect(
        screen.getByText(/this privacy notice is written in english only/i),
      ).toBeTruthy();
    });

    it("shows at least one contact email link in the notice", async () => {
      vi.mocked(resolveLocale).mockResolvedValueOnce("ja");
      await renderPage();
      // There are multiple email links on the privacy page; verify at least one is present.
      const links = screen.getAllByRole("link", { name: /privacy@pokememory.com/ });
      expect(links.length).toBeGreaterThan(0);
    });
  });
});
