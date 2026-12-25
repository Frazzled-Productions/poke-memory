import type { Metadata } from "next";
import ChildFriendlySummary from "@/components/privacy/ChildFriendlySummary";
import { resolveLocale } from "@/i18n/request";
import { inlineLink, mutedText } from "@/lib/utils/class-names";
import { CompanyDisclosure, COMPANY_NUMBER } from "@/components/CompanyDisclosure";

export const metadata: Metadata = {
  title: "Privacy Notice - Poké Memory",
  description:
    "How Poké Memory collects, uses, and protects your data under UK GDPR / GDPR.",
};

export default async function PrivacyPage() {
  const locale = await resolveLocale();
  const showEnglishOnlyNotice = locale !== "en";

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      {showEnglishOnlyNotice && (
        <p
          lang="en"
          className="mb-6 rounded border border-blue-200 bg-blue-50 px-4 py-3 text-sm leading-relaxed text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100"
        >
          This privacy notice is written in English only. It is the authoritative
          version. If you need help understanding it, please contact{" "}
          <a
            href="mailto:privacy@pokememory.com"
            className="underline underline-offset-2 hover:text-blue-700 dark:hover:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 rounded"
          >
            privacy@pokememory.com
          </a>
          .
        </p>
      )}
      <header className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight">Privacy Notice</h1>
        <p className={`mt-2 ${mutedText}`}>
          Last updated: 25 December 2026
        </p>
      </header>

      <div className="space-y-10 text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">

        <ChildFriendlySummary />

        {/* 1. Controller */}
        <section aria-labelledby="section-controller">
          <h2
            id="section-controller"
            className="mb-3 text-base font-semibold"
          >
            1. Who is the data controller?
          </h2>
          <p>
            Poké Memory is operated by Frazzled Productions Ltd (company number{" "}
            {COMPANY_NUMBER}), registered in England and Wales. Frazzled
            Productions Ltd is registered with the Information
            Commissioner&rsquo;s Office (ICO), registration number ZC165261.
            For questions about this notice or your personal data, contact{" "}
            <a
              href="mailto:privacy@pokememory.com"
              className={inlineLink}
            >
              privacy@pokememory.com
            </a>
            .
          </p>
          <CompanyDisclosure className="mt-2" />
        </section>

        {/* 2. Two paths */}
        <section aria-labelledby="section-paths">
          <h2
            id="section-paths"
            className="mb-3 text-base font-semibold"
          >
            2. Guest use vs. signed-in use
          </h2>
          <p className="mb-3">
            Poké Memory works in two modes and the data flows are very
            different.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Guest mode
          </h3>
          <p>
            All card progress and review history stays in your browser&rsquo;s
            local storage. Nothing about your cards is transmitted to any
            server we operate. Like every visitor, guests are covered by the
            technical error and performance diagnostics described in §3, which
            are sent to Sentry and contain no card progress. Pokémon sprites
            are served as static files from the same Cloudflare infrastructure
            that hosts the app; no third-party image CDN is involved.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Signed-in mode (GitHub, Google, or username and password)
          </h3>
          <p>
            When you sign in, via GitHub, Google, or a username and password you
            create directly, your per-card review history is synchronised to our
            database, held by Cloudflare in the EU, so you can continue across
            devices. This
            is where personal data processing begins and this notice applies in
            full.
          </p>
        </section>

        {/* 3. Data categories */}
        <section aria-labelledby="section-data">
          <h2
            id="section-data"
            className="mb-3 text-base font-semibold"
          >
            3. What data do we collect?
          </h2>
          <p className="mb-3">
            We collect only what is necessary to provide the spaced-repetition
            service. No payment data, no advertising identifiers, no precise
            location.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Per-card review state (authenticated users)
          </h3>
          <p className="mb-2">
            For each Pokémon flashcard you review, we store the FSRS
            spaced-repetition parameters needed to schedule your next review:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Card type and subject identifier (e.g. which Pokémon)</li>
            <li>Stability and difficulty (FSRS algorithm parameters)</li>
            <li>Scheduled interval in days</li>
            <li>Repetition count and lapse count</li>
            <li>FSRS state (new / learning / review / relearning)</li>
            <li>Due date, date of last review, date first seen</li>
          </ul>
          <p className="mt-2">
            Our review-history, settings, streak, and grade-log tables are
            keyed by your account&rsquo;s opaque user identifier (a UUID issued
            when your account was created). They do not contain your username, email
            address, or any profile information beyond that identifier.
          </p>
          <p className="mt-2">
            Separately, our sign-in system (Better Auth, open-source software
            running on our own server) maintains your account record in the same
            database. If you sign in via GitHub or Google, the OAuth provider
            returns a profile that typically includes the email address and
            display name associated with the account you signed in with, and your
            account identifier at that provider; we store these on the account
            record so we can identify you on your next sign-in. If you create a
            username and password account, we store your chosen username (which
            may be personal data if it identifies you), a one-way hash of your
            password (never the password itself), and a synthetic internal email
            address that is not a real address and is never shown to you or used
            to send you mail. In
            both cases this data is used only for authentication; it is never
            written into our review-history tables and is never used for
            marketing or tracking.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Settings and preferences
          </h3>
          <p>
            If you sign in, your application preferences (daily review limits,
            practice scope, theme, timezone, etc.) are also synchronised so
            they persist across devices.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Daily review activity (authenticated users)
          </h3>
          <p>
            We record which calendar dates you completed at least one review.
            This is stored in a <code>streak_days</code> table and used to
            calculate your review streak. It is an append-only log: dates are
            never removed except by a full progress reset. If you have turned
            on the streak reminder (see Web Push subscriptions below), this
            table is also read server-side, late in your local day, to decide
            whether you have an active streak and have not yet reviewed
            today.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Grade event log (authenticated users)
          </h3>
          <p>
            Each time you grade a card we append a row to a{" "}
            <code>grade_log</code> table recording the card type, subject
            identifier, the grade you chose, the entry date, and the precise
            timestamp it occurred (<code>occurred_at</code>). This log is used
            to compute per-user FSRS optimiser weights (the optimiser runs in
            your browser, on your device) and review statistics. It
            is append-only: individual entries are never mutated or deleted
            except by a full progress reset.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Web Push subscriptions (opt-in, signed-in PWA users only)
          </h3>
          <p>
            If you install the app to your Home Screen and opt in to daily
            review reminders, we store the Web Push subscription details your
            browser issues for that device: the push service endpoint URL,
            and the two cryptographic keys (<code>p256dh</code> and{" "}
            <code>auth</code>) the standard requires to deliver an encrypted
            notification. These are kept in a <code>push_subscriptions</code>
            {" "}
            table, scoped to your account.
          </p>
          <p className="mt-2">
            We use these values to send Web Push notifications: a daily
            reminder when you have Pokémon cards due for review, and, if you
            have an active review streak and have separately turned on the
            streak reminder toggle, an additional late-day reminder if you
            have not yet reviewed that day. You will never receive more than
            two notifications in a day. The subscription is deleted as soon as
            you turn the daily reminder toggle off, when you sign out on that
            device, when you delete your
            account, when your browser or operating system invalidates the
            endpoint, or when your account has 10 subscribed devices and you
            subscribe another one, which replaces the least recently
            subscribed device. Notification content is limited to the number of cards
            waiting for review (daily reminder) or your current streak length
            (streak reminder); no other personal data appears in a notification.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Aggregate analytics (all users)
          </h3>
          <p>
            Cloudflare Web Analytics counts page views in aggregate: page path,
            referrer, country, device type, and page-load performance. It sets
            no cookie and stores nothing on your device, and this data does not
            include card progress, review history, or any personally identifying
            information. It is held by Cloudflare and shown to us only as totals.
          </p>
          <p className="mt-2">
            On app open, the app also sends one event to our own server
            recording two bucketed, non-identifying properties: whether you are
            a new visitor, a returning guest, or signed in; and a coarse bucket
            for how many Pokémon you have mastered (0, 1&ndash;10, 11&ndash;50,
            or 50+). We keep only a count per day for each combination, in our
            own database. No raw counts, user IDs, IP addresses, page addresses,
            or card content are stored.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Error and performance diagnostics (all users)
          </h3>
          <p>
            To keep the service working and secure, we use Sentry to detect and
            fix faults. When the app hits an error, a report is sent
            containing the type of error, its message, a stack trace, standard
            browser details (browser, operating system and device type), the
            address of the page you were on, and a short trail of recent app
            events (breadcrumbs). For roughly 10% of visits, a performance
            trace (how long pages and requests take) is also sent. This
            applies to guests as well as signed-in users, but we do not send
            your card progress or review history. We do not attach your name,
            email address, account identifier or IP address to these reports,
            we do not send cookies or request bodies, and Session Replay
            (recording of screen activity) is switched off. Reports are sent
            through a first-party route on our own domain
            (<code>/monitoring</code>) to Sentry&rsquo;s EU region (Germany)
            and are kept for 90 days. Sentry is a sub-processor under a data
            processing agreement (see §6).
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Authentication cookie (signed-in users only)
          </h3>
          <p>
            When you sign in, our sign-in system sets an HTTP-only session cookie,{" "}
            <code>__Secure-better-auth.session_token</code>, containing a signed session
            token that keeps you authenticated across requests.
            This cookie is strictly necessary for the signed-in service to
            function; it is not used for tracking or advertising, and it is not
            set in guest mode. See §4 below for our PECR position on this cookie.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Feedback submissions (all users)
          </h3>
          <p className="mb-2">
            If you use the in-app feedback form, we collect:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Feedback category (e.g. bug report, suggestion)</li>
            <li>
              Free-text message (up to 2,000 characters). This message may
              contain personal data you choose to include; please do not include
              your name, email address, or other personal information in your
              message.
            </li>
            <li>The page pathname from which the feedback was submitted</li>
            <li>App version at the time of submission</li>
            <li>
              If you are signed in: an opaque user identifier (UUID) so we can
              follow up if needed. If you are a guest, no user identifier is
              included and your feedback is not linked to any identifiable account.
            </li>
          </ul>
          <p className="mt-2">
            Feedback is used only to improve the service and to investigate
            reported issues. It is not used for profiling or marketing. Bug
            reports trigger an automated notification email to our company
            mailbox, used for triage: this email includes a capped preview (up
            to 500 characters) of the message, plus the non-identifying
            metadata above (page, app version, timestamp) and a random
            reference for the report. No user identifier or email address is
            included. It is sent through Resend, a sub-processor under a data
            processing agreement (see §6), and we delete these emails 12 months
            after they arrive (see §8).
          </p>
        </section>

        {/* 4. Cookies and similar technologies (PECR) */}
        <section aria-labelledby="section-cookies">
          <h2
            id="section-cookies"
            className="mb-3 text-base font-semibold"
          >
            4. Cookies and similar technologies
          </h2>
          <p className="mb-3">
            This section sets out our position under the UK Privacy and
            Electronic Communications Regulations 2003 (PECR), which governs
            the use of cookies and similar client-side storage.
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            What we use
          </h3>
          <ul className="list-disc space-y-2 pl-5 mb-3">
            <li>
              <strong>Browser local storage (guest path).</strong> We store
              your card review state, application settings, and temporary
              superuser QA flags in <code>localStorage</code>. This storage
              never leaves your device; your card progress is not transmitted
              to any server we operate. It is strictly necessary for the app to function
              in guest mode.
            </li>
            <li>
              <strong>Session cookie (signed-in path only).</strong>{" "}
              When you sign in, via GitHub, Google, or username and password,
              our sign-in system sets an HTTP-only session cookie,{" "}
              <code>__Secure-better-auth.session_token</code>, containing a signed
              session token. This cookie is strictly
              necessary to keep you authenticated across requests. It is not
              set in guest mode and is not used for advertising or tracking.
            </li>
          </ul>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            What we do not use
          </h3>
          <p className="mb-3">
            We do not use tracking cookies, advertising cookies, or
            third-party profiling cookies of any kind. Cloudflare Web Analytics
            is a client-side script that collects aggregate, anonymous metrics
            (page path, referrer, country, device type, page-load performance).
            It sets no cookie and writes nothing to{" "}
            <code>localStorage</code> or any other terminal-equipment storage,
            so PECR Regulation 6 is not engaged, and it does not identify
            individual users. The daily app-open count sends a single message
            to our own server and stores nothing on your device either. The
            same is true of Sentry, our error
            monitoring service: it sets no cookie and stores nothing on your
            device, and its reports travel through a first-party route on our
            own domain (<code>/monitoring</code>).
          </p>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            PECR position: no consent banner required
          </h3>
          <p>
            Under PECR, consent is only required for cookies and similar
            storage that are not strictly necessary. Every item of client-side
            storage used by this app is strictly necessary for the service to
            function (the auth cookie and SRS state in local storage).
            Cloudflare Web Analytics, the daily app-open count and Sentry set
            no cookie and write nothing to terminal-equipment storage, so PECR
            Regulation 6 is not engaged by them at all. No consent banner is
            required. We disclose this position here for transparency.
          </p>
        </section>

        {/* 5. Purposes and lawful basis */}
        <section aria-labelledby="section-basis">
          <h2
            id="section-basis"
            className="mb-3 text-base font-semibold"
          >
            5. Why do we process your data and on what lawful basis?
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-700">
                  <th className="pb-2 pr-4 font-semibold text-zinc-600 dark:text-zinc-400">
                    Purpose
                  </th>
                  <th className="pb-2 pr-4 font-semibold text-zinc-600 dark:text-zinc-400">
                    Lawful basis
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                <tr>
                  <td className="py-2 pr-4">
                    Store and synchronise your review history across devices
                  </td>
                  <td className="py-2">
                    Contract performance: this is the core service you signed
                    up for
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">
                    Optimise the FSRS scheduler parameters for your retention
                    target
                  </td>
                  <td className="py-2">
                    Contract performance / legitimate interest in improving the
                    service
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">
                    Aggregate, anonymous page-view analytics
                  </td>
                  <td className="py-2">
                    Legitimate interest in understanding usage patterns (no
                    cookie, no individual tracking)
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">
                    Detect and fix errors and monitor performance (Sentry)
                  </td>
                  <td className="py-2">
                    Legitimate interest in keeping the service working and
                    secure (no cookie, no name or account identifier attached)
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">
                    Receive and act on feedback you submit voluntarily
                  </td>
                  <td className="py-2">
                    Legitimate interest in improving the service and resolving
                    reported issues
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 6. Sub-processors and third-party sign-in services */}
        <section aria-labelledby="section-subprocessors">
          <h2
            id="section-subprocessors"
            className="mb-3 text-base font-semibold"
          >
            6. Sub-processors and third-party sign-in services
          </h2>

          <h3 className="mb-1 mt-4 font-semibold text-zinc-700 dark:text-zinc-300">
            Sub-processors (DPA in place)
          </h3>
          <p className="mb-3">
            The following companies process personal data on our behalf as data
            processors. We have a data processing agreement in place with each.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-700">
                  <th className="pb-2 pr-4 font-semibold text-zinc-600 dark:text-zinc-400">
                    Processor
                  </th>
                  <th className="pb-2 pr-4 font-semibold text-zinc-600 dark:text-zinc-400">
                    Role
                  </th>
                  <th className="pb-2 font-semibold text-zinc-600 dark:text-zinc-400">
                    Data transferred
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                <tr>
                  <td className="py-2 pr-4 font-medium">Cloudflare, Inc.</td>
                  <td className="py-2 pr-4">
                    Hosting (Cloudflare Workers), our database (Cloudflare D1,
                    EU jurisdiction), nightly backups (Cloudflare R2, EU
                    jurisdiction) and aggregate page-view analytics (Cloudflare
                    Web Analytics)
                  </td>
                  <td className="py-2">
                    For signed-in users: per-card review state, daily activity
                    dates, grade event log, settings, push subscriptions,
                    feedback, and your account record and sign-in sessions,
                    stored in the EU. Backups are stored in the EU and kept for
                    90 days. For all users: aggregate, anonymous page views
                    with no cookie, and our daily app-open counts. Our{" "}
                    <code>/monitoring</code> route passes error reports
                    through to Sentry without storing them.
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium">
                    Sentry (Functional Software, Inc.)
                  </td>
                  <td className="py-2 pr-4">
                    Error monitoring and performance tracing
                  </td>
                  <td className="py-2">
                    Error reports (error type, message, stack trace, standard
                    browser details, page address, recent app events) and a
                    sample of performance traces, from guests and signed-in
                    users. No card data. We do not attach your name, email,
                    account identifier or IP address, and we do not send
                    cookies or request bodies. EU region (Germany); kept for
                    90 days.
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium">Resend</td>
                  <td className="py-2 pr-4">
                    Delivers our bug-report notification and weekly feedback
                    summary emails to our company mailbox (Google Workspace)
                  </td>
                  <td className="py-2">
                    A capped preview (up to 500 characters) of a bug
                    report&rsquo;s free-text message, plus non-identifying
                    metadata (page, app version, timestamp); the weekly summary
                    holds counts only. No user identifier or email address is
                    included. Each email is deleted from the mailbox 12 months
                    after it arrives.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3">
            Every request is checked on our server, so each account can only
            read and change its own rows.
          </p>

          <h3 className="mb-1 mt-6 font-semibold text-zinc-700 dark:text-zinc-300">
            Third-party sign-in services
          </h3>
          <p className="mb-3">
            When you sign in via GitHub or Google, that provider processes the
            authentication interaction as an <strong>independent controller</strong> under its own terms of service and privacy
            policy, not as our processor. We do not have a
            controller-to-processor DPA with these providers, and we do not
            instruct or control how they handle their side of the
            authentication flow.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-700">
                  <th className="pb-2 pr-4 font-semibold text-zinc-600 dark:text-zinc-400">
                    Provider
                  </th>
                  <th className="pb-2 pr-4 font-semibold text-zinc-600 dark:text-zinc-400">
                    Role
                  </th>
                  <th className="pb-2 font-semibold text-zinc-600 dark:text-zinc-400">
                    Data shared at sign-in
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                <tr>
                  <td className="py-2 pr-4 font-medium">GitHub (OAuth)</td>
                  <td className="py-2 pr-4">
                    Optional sign-in provider, used only if you choose
                    &ldquo;Continue with GitHub&rdquo;
                  </td>
                  <td className="py-2">
                    The OAuth token exchange is handled by our own server
                    (Better Auth). The provider returns your account
                    identifier at that provider and a profile (typically email
                    and display name), which we keep on your account record
                    for authentication. Our own review-history tables store
                    only the opaque user identifier.
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium">Google (OAuth)</td>
                  <td className="py-2 pr-4">
                    Optional sign-in provider, used only if you choose
                    &ldquo;Continue with Google&rdquo;
                  </td>
                  <td className="py-2">
                    The OAuth token exchange is handled by our own server
                    (Better Auth). The provider returns your account
                    identifier at that provider and a profile (typically email
                    and display name), which we keep on your account record
                    for authentication. Our own review-history tables store
                    only the opaque user identifier.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3">
            For details on how each provider handles the authentication
            interaction, see the{" "}
            <a
              href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
              target="_blank"
              rel="noopener noreferrer"
              className={inlineLink}
            >
              GitHub Privacy Statement
            </a>
            {" "}and the{" "}
            <a
              href="https://policies.google.com/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className={inlineLink}
            >
              Google Privacy Policy
            </a>
            .
          </p>
        </section>

        {/* 7. Cross-border transfers */}
        <section aria-labelledby="section-transfers">
          <h2
            id="section-transfers"
            className="mb-3 text-base font-semibold"
          >
            7. International transfers
          </h2>
          <p>
            The third-party services listed in §6 (Cloudflare; Sentry; Resend
            for bug-report notification emails; and, if you sign in via GitHub
            or Google, those providers) may process data outside the UK / EEA.
            Cloudflare stores our database and its backups in its EU
            jurisdiction, but each request is handled in the Cloudflare data
            centre nearest to you, which may be outside the UK / EEA, and
            Cloudflare, Inc. is based in the United States. Our data processing
            agreement with Cloudflare relies on the EU-US Data Privacy
            Framework (including its UK Extension) and the EU Standard
            Contractual Clauses (SCCs) with the UK International Data Transfer
            Addendum. Resend (our sub-processor) stores the emails it sends in
            the United States; our data processing agreement with it relies on
            the EU Standard Contractual Clauses with the UK International Data
            Transfer Addendum, and on the EU-US Data Privacy Framework
            (including its UK Extension). Sentry stores our data in its EU region (Germany), which
            the UK treats as adequate under the UK adequacy regulations for the
            EEA. Sentry&rsquo;s contracting company, Functional Software, Inc.,
            is based in the United States, so its staff may access reports
            remotely from there. Our data processing agreement with Sentry
            covers this: it relies on the EU-US Data Privacy Framework
            (including its UK Extension) and, where that does not apply, on the
            EU Standard Contractual Clauses together with the UK International
            Data Transfer Addendum issued by the ICO. GitHub and Google act as independent controllers under
            their own applicable transfer mechanisms, including their own
            published SCCs with end-users.
          </p>
        </section>

        {/* 8. Retention */}
        <section aria-labelledby="section-retention">
          <h2
            id="section-retention"
            className="mb-3 text-base font-semibold"
          >
            8. How long do we keep your data?
          </h2>
          <p>
            Your review history, daily activity log, grade event log, and
            settings are retained for as long as your account is active. If you
            delete your account or request erasure (see{" "}
            <a
              href="#section-rights"
              className={inlineLink}
            >
              Your rights
            </a>
            ), all rows associated with your user identifier are permanently
            deleted from our database straight away. To protect against data
            loss, we take a nightly backup of the database, kept for 90 days,
            and Cloudflare keeps a 30-day restore history of it; both are then
            automatically deleted, so your data can remain in a backup for up
            to 90 days after deletion. Backups are only used to restore the
            service after a failure.
          </p>
          <p className="mt-3">
            Feedback submissions are retained for 12 months from the date of
            submission and then automatically deleted, regardless of account
            status. A bug report&rsquo;s notification email, message preview
            included, is deleted from the mailbox 12 months after it arrives.
            It holds no user identifier, so it cannot be matched to your
            account: deleting your account does not remove it, but it never
            outlasts those 12 months.
          </p>
          <p className="mt-3">
            Error reports and performance traces held by Sentry are kept for
            90 days and then automatically deleted.
          </p>
        </section>

        {/* 9. Data-subject rights */}
        <section aria-labelledby="section-rights">
          <h2
            id="section-rights"
            className="mb-3 text-base font-semibold"
          >
            9. Your rights
          </h2>
          <p className="mb-3">
            Under UK GDPR and GDPR, you have the following rights where they
            apply:
          </p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Access</strong>: request a copy of the personal data we
              hold about you.
            </li>
            <li>
              <strong>Rectification</strong>: ask us to correct inaccurate
              data.
            </li>
            <li>
              <strong>Erasure</strong>: ask us to delete your data (&ldquo;right to
              be forgotten&rdquo;). You can also do this yourself from the
              Settings page: <em>Reset all progress</em> deletes your review
              history immediately, and <em>Delete account</em> permanently
              erases your account, all cloud data, and your sign-in identity,
              with no email request needed. Deleting your account also
              permanently deletes any feedback submissions linked to it. Error
              reports held by Sentry carry no identifier, so we usually
              cannot find or delete a specific person&rsquo;s reports; they
              are deleted automatically after 90 days and are unaffected by
              account deletion.
            </li>
            <li>
              <strong>Data portability</strong>: receive your data in a
              structured, machine-readable format. The{" "}
              <em>Export progress</em> option on the Settings page downloads
              your locally-cached review history as JSON. Note that this export
              reflects the data held in your browser&rsquo;s local storage, not
              necessarily the full authoritative copy in the cloud. If you are
              signed in and require a complete copy of the data we hold for you
              in our database, please contact us at{" "}
              <a
                href="mailto:privacy@pokememory.com"
                className={inlineLink}
              >
                privacy@pokememory.com
              </a>{" "}
              and we will provide a full export.
            </li>
            <li>
              <strong>Objection</strong>: object to processing carried out
              under legitimate interest.
            </li>
            <li>
              <strong>Restriction</strong>: ask us to restrict processing
              while a dispute is resolved.
            </li>
          </ul>
          <p className="mt-3">
            To exercise any of these rights, email{" "}
            <a
              href="mailto:privacy@pokememory.com"
              className={inlineLink}
            >
              privacy@pokememory.com
            </a>
            . If you signed in with GitHub or Google, please write from the email
            address associated with that account so we can verify the request. If
            you have a username and password account with no email address,
            please include your username in your message and we will ask you to
            confirm your identity by other means. We will respond within one
            month.
          </p>
        </section>

        {/* 10. Complaint route: us first, then the ICO */}
        <section aria-labelledby="section-ico">
          <h2
            id="section-ico"
            className="mb-3 text-base font-semibold"
          >
            10. Right to complain
          </h2>
          <p>
            If you are unhappy with how we use your data, email{" "}
            <a href="mailto:privacy@pokememory.com" className={inlineLink}>
              privacy@pokememory.com
            </a>
            . We will acknowledge your complaint within 30 days and try to
            resolve it. If you are in the UK, you can also complain to the
            Information Commissioner&rsquo;s Office (ICO):{" "}
            <a
              href="https://ico.org.uk/make-a-complaint"
              target="_blank"
              rel="noopener noreferrer"
              className={inlineLink}
            >
              ico.org.uk/make-a-complaint
            </a>
            . If you are in the EU, contact your national data protection
            authority.
          </p>
        </section>

        {/* 11. Children */}
        <section aria-labelledby="section-children">
          <h2
            id="section-children"
            className="mb-3 text-base font-semibold"
          >
            11. Children&rsquo;s data
          </h2>
          <p>
            Poké Memory is not directed at children under the age of 13. We do
            not knowingly collect personal data from under-13s. If you are
            under 13, please use guest mode only and do not create an account or
            sign in; guest mode stores your progress on your own device and
            no progress or account data is sent to us. For a plain-language version of this notice
            suited to younger readers, see the summary above. If you believe a
            child under 13 has created an account, please contact us at{" "}
            <a
              href="mailto:privacy@pokememory.com"
              className={inlineLink}
            >
              privacy@pokememory.com
            </a>{" "}
            and we will delete the data promptly.
          </p>
        </section>

        {/* 12. Changes */}
        <section aria-labelledby="section-changes">
          <h2
            id="section-changes"
            className="mb-3 text-base font-semibold"
          >
            12. Changes to this notice
          </h2>
          <p>
            We may update this notice when the data flows change (for example,
            if we add a new sub-processor or card type). Material changes will
            be announced via the{" "}
            <a
              href="/whats-new"
              className={inlineLink}
            >
              What&rsquo;s new
            </a>{" "}
            page. The &ldquo;last updated&rdquo; date at the top of this page will always
            reflect the most recent revision.
          </p>
        </section>

        {/* 13. Third-party content */}
        <section aria-labelledby="section-ip">
          <h2
            id="section-ip"
            className="mb-3 text-base font-semibold"
          >
            13. Third-party content and intellectual property
          </h2>
          <p className="mb-3">
            Poké Memory is an unofficial fan project. It is not
            affiliated with, endorsed by, or in any way connected to Nintendo,
            Game Freak, or The Pokémon Company.
          </p>
          <p className="mb-3">
            Pokémon and all related names, characters, sprites, cries, and
            other creative assets are trademarks and/or copyrights of Nintendo
            / Creatures Inc. / GAME FREAK inc. All rights remain with their
            respective owners. These assets are reproduced here for fan and
            educational purposes.
          </p>
          <p>
            Pokémon species data and sprites are sourced from{" "}
            <a
              href="https://pokeapi.co"
              target="_blank"
              rel="noopener noreferrer"
              className={inlineLink}
            >
              PokéAPI
            </a>
            {" "}(an open Pokémon data API). Sprites are self-hosted and served as
            static files from the same infrastructure as the app; no runtime
            requests are made to PokéAPI or any Nintendo-affiliated server.
          </p>
        </section>

        {/* Cross-link to Terms of Use */}
        <section aria-labelledby="section-terms-link">
          <h2
            id="section-terms-link"
            className="mb-3 text-base font-semibold"
          >
            14. Terms of Use
          </h2>
          <p>
            For the terms that govern use of the hosted service (including
            disclaimers, liability limitations, acceptable use, and governing
            law), see the{" "}
            <a
              href="/terms"
              className={inlineLink}
            >
              Terms of Use
            </a>
            .
          </p>
        </section>

      </div>
    </main>
  );
}
