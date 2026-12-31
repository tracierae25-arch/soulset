# Soulset development and billing validation

This branch is not the live site. Do not merge or deploy it until Tracie approves and the release checklist passes. This is a test-only integration: it cannot accept live Stripe keys and explicitly rejects the production origin.

## Local test (no paid services)

Download or clone the development branch, then serve the folder locally using `python3 -m http.server 8000`. Open `http://localhost:8000/` in the same browser throughout the test. Other origins display the isolated demo with no Stripe checkout. Demo and sandbox use separate local storage and IndexedDB. Account sign-in is for billing; journals and photos stay on the device, not in the account. Use dummy journal entries.

Development accounts project: nyeuidnbhrgxjylaanfk (London). Stripe: SoulSet sandbox, acct_1TDNfEGTXtI7ZG9k, not live.
Plans: £4.99 monthly and £35.99 yearly; eligible first-time subscribers receive a 7-day trial.

## Owner-only setup

Set these in the **Soulset Development** Supabase Edge Functions secrets dashboard, never in a public repository or chat:
* STRIPE_TEST_RESTRICTED_KEY: create a restricted key in the SoulSet sandbox (prefix rk_test_). Grant Customers write, Checkout Sessions write, Billing Portal Sessions write, Subscriptions read, Invoices read, Charges read. Do not grant broader access unless testing demonstrates a specific required permission.
* STRIPE_WEBHOOK_SECRET: reveal the signing secret for the existing sandbox endpoint we_1UsUxrGTXtI7ZG9kQluvhN5J (prefix whsec_).
* SOULSET_DEV_ORIGIN: http://localhost:8000

Configure Supabase Authentication URL settings: Site URL http://localhost:8000 and allowed redirect http://localhost:8000/. Confirm email sign-up and email confirmation are enabled. Supabase's default mail service may only send to authorised team members and is rate-limited; do not pay for a mail provider during development. The sandbox frontend imports the pinned Supabase SDK (2.121.0) from jsDelivr; bundle and review dependencies before release.

## Verify before publishing

1. Sign up using an authorised test email, confirm it, sign in, reset password, sign out and sign back in. Never send passwords to ChatGPT.
2. Confirm pending/unverified/anonymous users cannot access billing. Local demo flags must not grant sandbox entitlement.
3. In the sandbox only, use Stripe test card 4242 4242 4242 4242, never a real card. Test both plans, checkout cancellation, a successful trial, duplicate clicks, and restoring access from a different browser.
4. Verify subscription/trial access via the server, billing portal cancellation, trial expiry, failed invoice, refund, dispute, duplicate/out-of-order webhooks and revoked access. Check Stripe event logs and Supabase function logs.
5. Test small phone, large phone, tablet and desktop; keyboard navigation, contrast, zoom, offline display and safe data export/reset.
6. Before live release: review privacy and terms, UK tax and consumer disclosure obligations, email delivery and account deletion; production dependency bundling, security review and monitoring; separate live credentials and prices, production domain allowlist, approved migration and rollback plan. Do not promise cloud journal sync. Never merge/deploy without owner approval.

## Current status

Schema deployed to development only; RLS and grants checked. Both Edge Functions deployed and sandbox webhook registered. JavaScript syntax and mock entitlement checks passed. Sandbox credentials and origin verified. On 31 December 2026, an isolated synthetic test account successfully signed in and obtained unpaid/free status, created checkout, prevented duplicate checkout, opened a customer portal session, and expired the initial checkout. Stripe delivered the signed checkout.session.expired event. A second checkout was completed in Stripe's sandbox UI using Stripe's published test card and the £4.99 plan with a 7-day trial. Stripe confirmed a test-only trial, and the webhook recorded checkout.session.completed, customer.subscription.created and invoice.paid; the billing record became trialing. The synthetic trial was immediately cancelled in Stripe sandbox, with no invoice or proration; customer.subscription.deleted was received and billing status became canceled. No real payment or card was used. The synthetic account and event audit records remain in the development project only; the temporary diagnostic endpoint was disabled.

Still to verify: actual browser account sign-up/email confirmation/recovery; end-to-end Premium UI access and account restoration; annual checkout; self-service portal cancellation; failure/refund/dispute/renewal handling; mobile/keyboard/offline checks and production readiness. No live Stripe changes or main branch changes.

## Additional account checks (31 December 2026)

Owner confirmed the development Authentication Site URL and redirect allow-list are both set to http://localhost:8000 (redirect includes trailing slash). The public Auth settings confirm email provider enabled, signups allowed and auto-confirm disabled. HTTP checks: permitted development CORS preflight 204; production-origin preflight rejected 403; anonymous billing status rejected 401. Node tests (`node --test tests/*.test.cjs`) passed all five tests, including mocked signup, password reset, recovery, verified trial state, cancellation, inability to grant membership through local flags, fail-closed offline state, stale response after sign-out, and rejecting non-Stripe redirect. Actual email delivery and a visual device/browser test remain outstanding; the local browser executable is missing from this test environment. No real email or payment was used.

## Follow-up validation (31 December 2026)

Confirmed in the connected sandbox: active GBP prices 499/month and 3599/year, enabled test-only webhook targeting the development project, a canceled synthetic monthly subscription, and five saved webhook events (checkout completion and expiry, subscription creation and deletion, paid invoice). This corroborates the previous signing-secret test; no secret was revealed or changed. Hardened the frontend redirect to reject live Checkout sessions, unexpected action-specific hosts, credential-bearing URLs, non-default ports and responses arriving after the account changes. All six automated tests passed. The cloud browser's previous localhost preview returned an HTTP 401, so annual end-to-end checkout, real browser account recovery and device checks remain pending; no new Stripe subscriptions or charges were created in this follow-up. Main and production remain untouched.

## Wellbeing improvements and backend regression coverage (31 December 2026)

Development-only frontend: expanded the original affirmation and reflection library (20 per affirmation style; 31 reflection prompts), fixed local calendar-day selection across daylight saving transitions, added a descriptive 30-day mood/journal/habit activity review with no wellbeing scoring, added a daily recurring calendar event (.ics) download as an opt-in no-cost alternative to unsupported push notifications, and improved active navigation semantics and sandbox Premium labelling. Importing the event into the device calendar is required; exact notification behavior depends on the calendar. No service worker was registered.

Added unit-level tests of the actual TypeScript source (using Node 24's type stripping) with fake Stripe/Supabase dependencies: annual plan/eligible trial, existing subscriber/no repeat trial, checkout reuse, anonymous and production-origin rejection, guards on active/risk-review subscriptions, unsigned/invalid/live/duplicate webhook events, paid and failed invoices, cancellations, full refund/risk handling, retry on processing failure, and eligibility based on paid invoices/unexpired trials. These are mocks, not real Stripe events. Existing and new tests: 15/15 passing via `node --test tests/*.test.cjs`. Browser still returns HTTP 401 at the old local preview and the local Chromium executable is unavailable; real annual checkout, browser account flow, actual failed payment and renewal, calendar import and visual QA remain unverified. No backend deployment, new Stripe charges, or main branch change.

Launch gate: privacy/terms drafts need review against the actual architecture, including Supabase auth and billing data, third-party font/CDN requests, device calendar imports, first-time trial eligibility, cancellation timing, account deletion, tax and consumer requirements. Do not publish promotional copy or merge this branch before owner approval and end-to-end testing.

## Browser CI validation (31 December 2026)

The old cloud localhost preview was inaccessible (HTTP 401) and the local execution environment lacked Chromium. Added a development-only GitHub Actions workflow on a standard free public-repository runner, with read-only repository permissions, no secrets, a 12-minute timeout, no deployment step, and all browser external requests intercepted or blocked. The first run succeeded: https://github.com/tracierae25-arch/soulset/actions/runs/52897153099 . The actual Chromium test exercised onboarding, journal/mood/reflection, 30-day review, calendar file download, simulated Premium navigation, horizontal overflow and JS exceptions at 360×740, 390×844, 768×1024 and 1440×900. A fifth browser scenario with mocked Supabase and Stripe routes exercised sign-in, annual checkout redirect, trial entitlement, portal cancellation, Premium revocation and sign-out. All 15 unit/regression tests also passed. These browser scenarios use synthetic data, do not contact Stripe or Supabase and do not prove real checkout completion, actual email delivery, calendar import or physical iPhone Safari behaviour.

Separately verified the actual Stripe sandbox customer portal configuration: enabled, cancellation at period end with no proration, payment-method update and invoice history enabled, pause and plan change disabled. Its terms and privacy links are unset and should be reviewed for production. No changes to portal configuration, actual subscription records, production or live billing. Remaining billing work: actual annual sandbox checkout, real failed payment and renewal scenarios, real portal cancellation and cross-device email/auth access. Live Stripe Tax configuration is a separate owner decision before launch.

## Annual paid sandbox verification (31 December 2026)

Using only the connected Stripe sandbox (`livemode=false`) and an existing synthetic development customer with its saved Stripe test card, created an annual subscription via the Stripe API. The first invoice was paid for GBP 3599 in test mode; the subscription became active. The development Supabase database recorded `invoice.paid` and `customer.subscription.created`, and its billing account status became active. Immediately canceled the test subscription with no additional invoice or proration; the signed `customer.subscription.deleted` event arrived and the database status became canceled. No real money or live configuration was involved. Stripe Tax remained disabled for this test, per owner approval. This verifies actual subscription payment and webhook synchronization, but not the browser-hosted checkout, renewal, or declined payment experience. The original development index was also verified against its GitHub blob and 15/15 automated tests passed. A separately provided offline private HTML review copy disables billing and external connections, uses a dedicated local storage namespace, and passed the guest/preview regression test; it is not an actual billing environment. The local executable wrapper still points to a missing Chromium binary, so that exact offline copy has not been visually tested in the execution environment. Prior development CI browser tests remain valid for the unmodified branch source.
