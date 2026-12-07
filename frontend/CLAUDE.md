# Claimsflow Frontend - Guide for Claude Code

## What this is
The React frontend for Claimsflow, a student health and dental benefits
claims app. It consumes the Django REST API in this same repo (backend at
the repo root). Two roles in one app: members (policyholders) file and track
claims; adjusters review, approve, and reject them.

The visual design is already decided and drafted. Match it faithfully. Do
NOT introduce a component library (MUI, Chakra, Ant, Bootstrap) or a
different look.

## Stack (fixed - do not substitute)
- Vite + React + TypeScript
- React Router for routing and protected routes
- Plain CSS with design tokens (CSS variables) + CSS Modules for styling
- TanStack Query (@tanstack/react-query) for data fetching and caching
- React Context for auth state (token + current user)
- Native fetch, wrapped in a small typed API client. No axios.
- Controlled inputs for forms (React Hook Form only if validation gets heavy)

## Design tokens (reproduce the drafts exactly)
Put these in a global tokens stylesheet as CSS variables.

Fonts (Google Fonts): headings use "Fraunces" (weight 500); body, UI, and
data use "IBM Plex Sans". Money and IDs use font-variant-numeric: tabular-nums.

Colors:
- --paper #F6F4EF (app background)
- --surface #FFFFFF (cards, panels, inputs)
- --ink #1C2B2D (primary text)
- --muted #566160 (secondary text), --faint #8A938F (tertiary labels)
- --line #E4E0D7 (hairline border), --line-soft #EFEBE2
- --accent #0F5B57 (teal, primary actions), --accent-hover #0C4A47, --accent-tint #E7F0EE
- Adjuster dark sidebar: --nav-dark #13302E, --nav-dark-active #1F4541
- Status pending: text #92500A on #F6E8D1
- Status approved: text #15603E on #E0EEE5
- Status rejected: text #8F2E27 on #F3E2DF
- Status neutral/closed: text #4B5563 on #EAE7E0

Shape and type:
- Radius: inputs and buttons 9px, cards 14-16px, pills 999px
- Flat surfaces with hairline borders, minimal or no drop shadows
- Labels: uppercase, 11px, letter-spacing .07em, --faint
- h1 ~30px Fraunces 500; section headings ~18-21px Fraunces 500; body 14px
- Spacing on an 8px base

Layout:
- Member screens: light left sidebar (--surface, --line border). Adjuster
  screens: dark sidebar (--nav-dark). This visual split distinguishes roles.
- Data as real tables and lists, not oversized cards. Status as small pills.
- Mobile-friendly: sidebar stacks above content at narrow widths; wide
  tables scroll in a horizontal container. The app must work at phone width.

## API contract
Base URL comes from the VITE_API_URL env var (e.g. http://localhost:8000).
The backend API reference (docs/API.md at the repo root) is the SOURCE OF TRUTH for exact
paths, request bodies, and error codes. Read it before building API calls;
the summary below is a guide, not a substitute.

Auth:
- POST /api/auth/token/ with {username, password} -> {token}
- Send every authenticated request with header: Authorization: Token <key>
- GET /api/me/ -> {username, role: "member"|"adjuster"|null, enduserid,
  certificateid, employeeid, fullname, email}. Call it right after login to
  decide which UI to show. role null = a valid login with no linked
  identity; show a "no access" screen.

Member:
- GET /api/claims/ returns only the member's own claims
- GET /api/claims/{id}/
- GET /api/next-ids/ -> {claim_id, payment_id} (call before filing; the
  backend has no auto-increment IDs)
- POST to the file-claim endpoint with the claim fields (policy, provider,
  benefit, service date, amount, claimant, receipt, claim_id from next-ids)
- Reference lists for dropdowns: policies, providers, benefits

Adjuster:
- GET /api/claims/ returns assigned claims
- GET /api/bank-accounts/?claim={id} (adjuster only) for the approve form
- POST approve with {payment_id (from next-ids), reimbursed amount,
  percentage, bank_account}; POST reject

Data conventions:
- Money amounts come back as STRINGS ("300.00"). Keep them as strings for
  display; never parse to float for display. Use tabular-nums.
- Foreign keys come back as IDs, not nested objects. Map IDs to names using
  the reference lists you load (providers, policies).
- Errors are clean JSON (e.g. {error, message}). Surface the message to the
  user. 401 = not logged in (redirect to login). 403 = role/ownership denied.
  404 = not found. 409 = conflict (e.g. duplicate_key, claim_not_pending).
  400 = validation (e.g. invalid_reference, provider_not_serving_policy,
  check constraint). On a duplicate_key when filing or approving, refetch
  /api/next-ids/ and retry once.

## App structure
- AuthContext: holds token (persisted to localStorage) and the /api/me/
  user; provides login/logout.
- A typed fetch client that attaches the token and parses errors.
- Protected routes: redirect to /login when no token; route to member vs
  adjuster areas by role.
- Reusable components: StatusPill, a data table, form field + inline error,
  the sidebar shell (light and dark variants), money/date formatters.
- Screens: Login, Member "My claims", File a claim, Adjuster review queue
  (matching the drafts).

## Working rules (mirror the backend)
- After each working stage, confirm it runs, append a dated entry to the
  repo CHANGELOG.md, and git commit with a clear message.
- Never commit node_modules, .env, or secrets. The frontend .env holds only
  VITE_API_URL (not secret, but keep it out of git by convention).
- Accessibility: real <button>, <a href>, <label> + <input>; aria-labels on
  icon-only buttons; text contrast at least 4.5:1.
