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

Schema deployed to development only; RLS and grants checked. Both Edge Functions deployed and sandbox webhook registered. JavaScript syntax and mock entitlement checks passed. Actual Stripe checkout, email delivery, webhook event handling and mobile layout are not yet end-to-end verified. No live Stripe changes or main branch changes.
