# RERAISE Winter Edition — candidate

This Draft PR is a small, reversible presentation layer based on `origin/main` at `782b406f3621e8ae2392dbb467ca1c0602ff1af7`. It does not change stored avatars, navigation, registration, ratings, achievements, migrations, or production data.

## Server switch

The feature is off by default. Enable only in the server environment with:

```text
RERAISE_WINTER_EDITION=on
RERAISE_WINTER_EDITION_EXPIRES_AT=2027-01-31T23:59:59Z
```

Expiry is enforced server-side. The app container receives environment variables only when created: changing the host `.env` does not update a running container. To activate or roll back, change `RERAISE_WINTER_EDITION` / `RERAISE_WINTER_EDITION_EXPIRES_AT` in the host environment and recreate the app container using the approved operational procedure. The client polls the no-store endpoint every 60 seconds; expiry takes effect in the running process when the configured timestamp passes. After the winter window, remove the provider, banner and CSS in one small follow-up and unset the variables.

## Scope and QA

- Home avatar: custom/Telegram URL and initial fallback are untouched; decoration is an absolute, pointer-events-none layer.
- Profile avatar: existing `PlayerAvatarImage` and “Сменить аватар” control remain unchanged.
- Decoration has no layout dimensions of its own, uses `aria-hidden`, and honors reduced motion.
- Validate at 360, 390, 430px and desktop with safe-area insets. Browser QA must measure `document.documentElement.scrollWidth <= window.innerWidth`, verify image `naturalWidth`/fallback behavior, and confirm the registration CTA remains actionable.
- Preview work must use synthetic authenticated fixtures only; do not expose a production route for visual QA.

## Verification

Focused tests: `npm test -- config/__tests__/winter-edition.test.ts components/winter-edition/__tests__/winter-avatar-decoration.test.tsx`.

Unchanged-main baseline (fresh `npm ci`, exact commit above): **314 passing test files, 3987 passing tests, 11 failing files / 69 failing tests, 27 skipped files**. The baseline comparison is individual-test based; this candidate does not attempt unrelated failures.
