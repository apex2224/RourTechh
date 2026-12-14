# RouR Tech: Firebase Data to Hostinger Migration Roadmap

**Status:** Local migration preparation is in progress; Firestore remains the active source of truth.
**Scope confirmed:** Move only Firestore `articles` and `articleImages` to Hostinger MySQL. Keep Firebase Authentication and leave `inquiries`, `sitePageSeo`, and `cmsMetadata` in Firestore.

> Keeping Firebase Authentication means this is not complete removal of every Firebase dependency. The Firebase client SDK and Auth configuration must remain. Phase 11 removes the Firestore runtime dependency and unused Storage configuration only after cutover is verified.

## Approval and change controls

- A private Firestore JSON export was created and verified. No Firebase data has been modified or deleted. No Hostinger database, environment variable, or DNS record has been changed; nothing has been uploaded or deployed.
- Keep the current Firestore database as the source of truth until migration verification and explicit cutover approval.
- Do not deploy to `rourtech.com`, create a database, open remote database access, change environment variables, or change DNS without approval for that phase.
- After each approved phase, report implemented work, created/modified files, test evidence, unresolved issues, and rollback status; then request approval before the next major phase.
- Exported inquiry data contains personal information. Keep raw exports, SQL dumps, and credentials outside Git and do not send them in chat.
- The roadmap is a proposed design. Collection counts, actual Firebase Storage objects, MySQL version/capacity, and persistent upload-directory behavior still need verification.

## Phase checklist

- [x] **Phase 1 — Existing Project Audit:** completed read-only; see the audit below.
- [~] **Phase 2 — Firebase Data Backup:** five-collection JSON export completed and verified; native backup and Storage inventory remain outstanding.
- [~] **Phase 3 — MySQL Database Architecture:** blog-only schema and guarded importer prepared locally; Hostinger engine/capacity/database are not verified.
- [~] **Phase 4 — Node.js Backend and REST API:** blog read/write/image routes implemented locally; live database/API integration remains untested.
- [~] **Phase 5 — Image and File Storage Migration:** WebP BLOB import and API paths prepared; no image has been uploaded to Hostinger.
- [~] **Phase 6 — CMS and Frontend Integration:** article paths are wired behind an explicit backend flag; inquiries and page SEO remain on Firestore.
- [~] **Phase 7 — Authentication and Security:** server-side Firebase token verification and UID allowlist are implemented; production configuration and authorization tests remain pending.
- [~] **Phase 8 — SEO and URL Preservation:** blog routes/sitemap use the selected backend; source-to-target URL parity remains unverified.
- [~] **Phase 9 — Testing and Bug Fixing:** typecheck, production build, importer tests, and private-export validation passed; live DB/API and browser tests remain pending.
- [ ] **Phase 10 — Hostinger Production Deployment:** pending all earlier gates and explicit production approval.
- [ ] **Phase 11 — Firebase Dependency Removal:** pending cutover verification; remove Firestore dependencies only, retain Firebase Auth.

## 1. Read-only project audit

### Firebase services and dependencies found

- **Firebase Authentication:** browser SDK in use for admin email/password and Google popup sign-in, sign-out, and password reset. The CMS checks the signed-in user and restricts it to two configured UIDs.
- **Cloud Firestore:** browser SDK reads/writes for admin features and contact inquiries; server-side Firestore REST reads for published blog content, page SEO, and sitemap generation.
- **Firebase Storage:** `storage.rules` defines an `/articles/{articleId}/{fileName}` rule, but the inspected application code has no `firebase/storage` import or Storage upload/download call. Confirm the live bucket is empty or separately inventory/download any objects before removing Storage configuration.
- **Realtime Database:** no SDK use found. `databaseURL` is present in the Firebase configuration object only.
- **Firebase Analytics:** a measurement ID is accepted by the Firebase config, but no Analytics SDK import/use was found. The cookie policy says Analytics is not used.
- **Package:** `firebase` is the only Firebase package in `package.json`; no Firebase Admin SDK is currently present.

### Firestore collection inventory

| Collection | Current document shape / behavior | Access and migration notes |
|---|---|---|
| `articles` | String document ID; `id`, `slug`, `title`, `seoTitle`, `seoDescription`, `category`, optional `blogType`, `tags[]`, nested `author{name,role,avatar}`, `featuredImage`, `publishDate`, `readTime`, `excerpt`, Markdown `content`, optional TipTap `contentJson`, `status` (`published`/`draft`), optional `relatedServiceId` and `relatedPostSlugs[]`. | Public reads are limited to published documents; admins can read all and create/update/delete. Existing slug, length, category, content and URL validation is in Firestore rules and must be reproduced server-side. |
| `articleImages` | Document ID normally matches article ID; `imageData` is base64 WebP, `contentType: image/webp`, `byteLength`, `updatedAt`. Current UI optimizes to at most 1600px and 600 KiB. | Public reads are allowed only when the related article is published; admins can read/write/delete. Existing article save/delete operations batch article and image changes. |
| `inquiries` | `id`, Firestore `createdAt` timestamp, `name`, `email`, optional `phone`, `company`, `service`, `budget`, `description`, `status` (`new`, `reviewed`, `contacted`, `proposal_sent`). | Public can create only validated new inquiries; admins can list, update status, and delete. The form saves first, then sends an EmailJS notification; it provides an email retry if the notification fails. |
| `sitePageSeo` | Document ID is a page ID; `h1`, `seoTitle`, `metaDescription`, `focusKeyword`, `socialTitle`, `socialDescription`, `updatedAt`. | Public can read individual settings; admins can list and create/update. Settings affect H1 and metadata for 23 configured page routes. |
| `cmsMetadata` | `blog` document with `{ initialized: true }`. | Public get is allowed; only admins can initialize; delete is disallowed. The CMS uses it to seed static starter articles once. Preserve this one-time initialization behavior without re-seeding over migrated content. |

Inventory is based on source and rules, not a live Firestore export. Actual document counts, unexpected fields, subcollections, and orphan image documents remain unverified.

### CMS and application integrations

- `/admin` includes article create/edit/delete, publish/draft visibility, rich-text editing, image optimization/upload, inquiries list/status updates, page SEO editor/live preview, and an SEO/sitemap tab.
- Public home/blog listing/blog detail use static starter posts plus Firestore-backed published content. Blog detail pages preserve slug-based URLs, canonical URLs, Open Graph/Twitter metadata, and JSON-LD.
- `sitemap.ts` reads published slugs and uses a one-hour revalidation policy. Page SEO reads are request-time/no-store.
- Contact submissions are persisted to Firestore before EmailJS sends notification. EmailJS remains a separate integration and is not a Firebase service.
- The MCP, markdown, and `llms.txt` route handlers are independent of Firebase and should remain unchanged.
- Privacy, cookie, and data-deletion pages describe current Firebase/EmailJS processing and must be updated after the data cutover, while documenting that Firebase Auth remains.

### Security baseline

- `firestore.rules` is the authoritative access control for current data: public published-article reads, public inquiry creation with field validation, admin-only CMS mutations, and conditional image reads.
- `storage.rules` has a separate admin UID check and image size/type restrictions, but code usage was not found.
- Admin UIDs are also checked client-side in `adminAuthorization.ts`; this is UI gating, not a replacement for server authorization.
- For the new APIs, verify Firebase ID tokens on the server and enforce an allowlist from **server-only** configuration. Never trust a client-supplied UID or a `NEXT_PUBLIC_*` allowlist. Keep database credentials server-side and use parameterized SQL.
- Hostinger environment-variable values were masked during the read-only inventory; no secret values were read or copied.

### Project/runtime test baseline

- Next.js App Router, TypeScript, React, Tailwind; no Firebase-specific backend/API route exists today.
- No test/spec files or test script were found. `package.json` has build/start/dev/lint scripts; establish a test runner and a behavior baseline before changing persistence.
- The local worktree was clean during the audit. No source files were changed for this roadmap.

## 2. Hostinger compatibility findings

| Capability | Read-only finding | Planning consequence |
|---|---|---|
| Website/runtime | Hostinger account has an active `hostinger_unlimited_v6` order; `rourtech.com` is listed as an enabled `nodejs` website. | The existing site is already on Hostinger Node.js, so this is primarily a data/API migration, not a DNS move. Verify exact plan eligibility and stored Next.js build settings in hPanel before relying on future production builds. |
| Node.js deployment | Hostinger deploy tooling supports Node.js/Next.js builds, build polling, and Node major versions 18/20/22/24. Existing website type confirms Node.js is already in use. | Keep Next.js server rendering and route handlers; do not convert to a static export. Confirm the active runtime/build settings and Node compatibility in the deployment phase. |
| MySQL | Hostinger exposes MySQL database setup/list operations. The current website account returned zero databases. | MySQL is a supported setup path, but no database is provisioned. Exact database quota, MySQL/MariaDB version, limits, and cost are not confirmed; verify before schema creation. |
| Persistent media files | Hostinger file APIs can list files under the website document root. This does **not** prove uploads survive an application deploy or that a durable writable directory exists outside the release. | Do not assume `public/` is durable. Test a non-public fixture through restart and a staged deploy. The proposed conservative design stores the current small WebP images as MySQL `MEDIUMBLOB`; reconsider only if a durable media path/object store is verified and approved. |
| API deployment | Existing Next.js App Router server pages and route handlers are hosted as a Node.js site. Hostinger build/deploy is asynchronous for Node.js, and deploys overwrite website contents. | Add route handlers inside the existing app; use a staging/test deployment first. Poll deployment until completed. Production deployment requires a fresh backup and explicit approval. |
| Environment variables | Existing Hostinger environment has Firebase client keys and EmailJS keys; values are masked. No DB keys appeared in the key list. Hostinger variable replacement replaces the **whole set**. Next.js `NEXT_PUBLIC_*` values require a fresh build. | Build a complete environment manifest from trusted local inputs before replacing anything. Preserve all required EmailJS and Firebase Auth keys; add DB and server-only Auth-verification settings without exposing secrets. |
| Backups/recovery | Read-only snapshot inventory showed scheduled file backups, including daily snapshots through 2026-12-14; Hostinger’s snapshot listing covers the previous 49 days. No database snapshots were returned because no database exists. Manual backup availability is plan-dependent; the current plan’s manual-backup entitlement is unverified. | Before every production change, verify a current file backup and create/verify a separate MySQL dump after DB creation. Test restore procedures; do not rely on file snapshots alone. |

## 3. Proposed target architecture

```mermaid
flowchart LR
  Browser["Public site / admin CMS"]
  Next["Next.js 16 Node.js app on Hostinger"]
  Auth["Firebase Authentication (retained)"]
  API["Next.js route handlers"]
  MySQL[("Hostinger MySQL")]
  Email["EmailJS notification"]
  Images["article_images table (WebP BLOB)"]

  Browser -->|"public pages"| Next
  Next -->|"server repository reads"| MySQL
  Browser -->|"Firebase sign-in; ID token"| Auth
  Browser -->|"admin API + Bearer ID token"| API
  API -->|"verify token + admin UID allowlist"| Auth
  API --> MySQL
  Browser -->|"inquiries and page SEO (unchanged)"| Firestore
  Browser -->|"send/retry notification after save"| Email
  API --> Images
  Next -->|"published image response"| Images
  Firestore[("Firestore: inquiries / page SEO")]
```

Firestore remains untouched and available for rollback throughout migration and the agreed retention window. No Firebase Auth user/password migration is planned because Auth is explicitly retained.

## 4. Blog-only MySQL schema

The local migration currently implements only the two blog tables below. Confirm Hostinger’s SQL engine/version, database capacity, and backup behavior before applying it. Inquiries, page SEO, and CMS metadata are intentionally excluded and remain in Firestore.

| Table | Columns and constraints |
|---|---|
| `blog_articles` | Firestore document ID primary key; unique slug; article and SEO strings; tags/author/content JSON stored as validated text; `content` as `MEDIUMTEXT`; published/draft status; optional related fields; UTC create/update timestamps. |
| `blog_article_images` | Image/article ID primary key; WebP content type; image bytes in `MEDIUMBLOB`; byte length and update timestamp; foreign key to `blog_articles` with delete cascade. |

The executable schema is [001_blog_tables.sql](../db/migrations/001_blog_tables.sql). Keep Firestore document IDs and image references unchanged; the importer rejects missing image references and verifies byte lengths/checksums.

## 5. Implemented blog REST/API contract

Admin calls use `Authorization: Bearer <Firebase ID token>`. Every admin route verifies the token server-side and checks the private UID allowlist. Public routes expose only published articles and their images. Exact status/error JSON will be frozen before implementation.

| Method and route | Purpose | Authorization / key behavior |
|---|---|---|
| `GET /api/v1/blog?limit=` | Public published article list. | Public; validates/caps `limit` and returns published articles only. |
| `GET /api/v1/blog/{slug}` | Public article detail. | Public; returns only published articles; 404 for drafts/missing slugs. |
| `GET /api/v1/blog-images/{articleId}` | Serve WebP image bytes. | Public only for published articles; an authorized admin token can preview draft images. |
| `GET /api/v1/admin/blog` | Load all CMS articles. | Firebase ID token and server-only UID allowlist required; includes drafts. |
| `PUT /api/v1/admin/blog` | Save article upserts, deletions, and image changes. | Admin token; validates fields and applies SQL changes in a transaction. |

Inquiry and page-SEO APIs are not part of this migration; their current Firestore flows remain unchanged.

Server-rendered pages should call the same repository functions directly rather than make HTTP calls back into their own API. Public API routes are for browser-side refreshes and image delivery. The CMS appearance and workflows remain unchanged.

## 6. Phase-by-phase execution plan

### Phase 1 — Existing Project Audit

- **Objective:** Establish the current Firebase behavior, data contracts, security rules, and hosting baseline.
- **Exact tasks:** Inventory Firebase SDK/REST uses; identify collections/fields/rules; map CMS and EmailJS flows; inspect routes, environment-key names (masked), Hostinger Node.js site, database presence, and backup snapshots; record unknowns.
- **Files modified:** None.
- **New files:** This roadmap only.
- **Packages:** None.
- **Expected output:** Audit and compatibility findings in sections 1–2.
- **Testing procedure:** Read-only source/rules/config search; confirm no test/spec files and no test script. No application build run because no code changed.
- **Potential risks:** Static inspection cannot reveal live document counts, unexpected fields, actual Storage objects, current build settings, or provider quota.
- **Rollback:** No application/account changes; nothing to roll back.
- **Completion criteria/status:** **Completed** for the static audit. Runtime/data facts remain gated until authorized backup and provider checks.

### Phase 2 — Firebase Data Backup

- **Objective:** Create a restorable source backup and a private, deterministic migration dataset without altering Firebase.
- **Exact tasks:** Confirm billing/quota and export authorization; confirm Firestore database ID `default`; inventory Firebase Storage separately; export all Firestore documents to a dated private location; produce a per-collection count/ID/checksum manifest; capture a second final reconciliation export before cutover; keep PII out of logs.
- **Files modified:** Later: `.gitignore` (ignore migration output/dumps); `package.json`/lockfile (only if an approved exporter needs a package).
- **New files:** `scripts/migration/export-firestore.mjs`, `scripts/migration/verify-export.mjs`; local-only export and manifest directory outside Git.
- **Packages:** `firebase-admin` for authorized document-level export if selected; `gcloud` only if using native managed export (external tool, not an npm dependency).
- **Expected output:** Native Firestore backup plus normalized per-collection JSON/manifest suitable for MySQL import; separate Storage inventory if any bucket objects exist.
- **Testing procedure:** Verify collection counts, document IDs, field/type checks, image base64 decode/length, and export checksums; restore a backup only into a disposable database/project if the user approves that test.
- **Potential risks:** Native managed export requires Blaze/billing and a Cloud Storage bucket and incurs one read per exported document; an exhausted quota may prevent a document-level export. Native export files are not directly MySQL-importable. Exports may include contact PII and are not an exact point-in-time snapshot if records change during export.
- **Rollback:** Source Firebase remains authoritative and unchanged. Delete no source records; keep the export private and retain it until the user approves a retention/deletion policy.
- **Completion criteria/status:** **In progress.** The approved five-collection JSON export completed and its manifest counts and SHA-256 checksums were verified. It contains 33 `articles`, 33 `articleImages`, 1 `inquiries`, 0 `sitePageSeo`, and 1 `cmsMetadata` documents. The `sitePageSeo` collection was confirmed empty by the user. Native Firestore backup and Firebase Storage bucket inventory are still outstanding; no source records were changed or deleted.

### Phase 3 — MySQL Database Architecture

- **Objective:** Provision and verify a Hostinger MySQL schema that preserves all source fields and query behavior.
- **Exact tasks:** Confirm quota/cost, engine/version, charset, DB backup entitlement and connection host; create an isolated migration database; apply versioned schema; add indexes for slug, publication status, and inquiry ordering; implement migration tracking and idempotent upserts; grant the app only required privileges.
- **Files modified:** `package.json`/lockfile; `.env.example`; `.gitignore` if export artifacts are not already excluded.
- **New files:** `db/migrations/001_initial_schema.sql`; `src/lib/server/db.ts`; `src/lib/server/repositories/{articles,images,inquiries,page-seo}.ts`; `scripts/migration/import-mysql.mjs`; `scripts/migration/verify-mysql.mjs`.
- **Packages:** `mysql2` (promise pool); `firebase-admin` only if needed for later token verification/export. No ORM is proposed initially.
- **Expected output:** Empty versioned schema, controlled DB connection, idempotent import path and a sanitized verification report.
- **Testing procedure:** Apply schema to a disposable database; test insert/select/update/delete transactions, JSON handling, timestamps, UTF-8 content, 600 KiB WebP payload, and migration rerun without duplicates.
- **Potential risks:** Plan may not permit a new database or required capacity; JSON support/version mismatch; connection limits/timeouts; large BLOBs affecting DB size/backups.
- **Rollback:** Drop only the isolated, newly created migration database after explicit approval; keep Firestore intact and do not point production at it.
- **Completion criteria/status:** **Preparation in progress.** Local blog schema and guarded importer exist; Hostinger capacity, database creation, schema application, and DB-level tests remain pending.

### Phase 4 — Node.js Backend and REST API

- **Objective:** Add a server-side MySQL data boundary for blog articles and images while leaving inquiry and page-SEO Firestore paths unchanged.
- **Exact tasks:** Add a pooled MySQL connection; implement validated blog reads/writes and image delivery; preserve published-only reads, sort order, transactional article/image changes, and server-side Firebase Auth authorization; use parameterized SQL and explicit errors. Inquiry write endpoints are out of scope.
- **Files modified:** `src/lib/serverBlogPosts.ts`, `src/lib/serverPageSeo.ts`, `src/app/sitemap.ts` and related Firebase data helpers as needed; `next.config.mjs` only when CSP/API behavior requires it.
- **New files:** `src/app/api/v1/blog/route.ts`, `src/app/api/v1/blog/[slug]/route.ts`, `src/app/api/v1/blog-images/[articleId]/route.ts`, `src/app/api/v1/inquiries/route.ts`, `src/app/api/v1/admin/{articles,inquiries,page-seo}/...`; `src/lib/server/auth.ts`, `src/lib/server/validation.ts`, and repository modules.
- **Packages:** `mysql2`; `firebase-admin` for server verification if selected; `vitest` (dev) for focused TypeScript/unit tests if approved.
- **Expected output:** Server-side MySQL reads and documented, validated route handlers with stable JSON/status contracts.
- **Testing procedure:** Unit-test validation/repository behavior; integration-test handlers against isolated MySQL; assert unauthenticated/unauthorized responses, published-only results, correct status codes, and SQL parameterization.
- **Potential risks:** MySQL/API errors must not be hidden by empty-list fallbacks; auth token verification may fail if server config is incomplete; rate limits and connection pool must fit Hostinger limits.
- **Rollback:** Keep the existing Firestore path behind an explicit temporary backend switch until the cutover gate; redeploy the last known-good build if API validation fails.
- **Completion criteria/status:** **Preparation in progress.** Blog routes are implemented locally; DB integration tests, API authorization tests, and live runtime checks remain pending.

### Phase 5 — Image and File Storage Migration

- **Objective:** Preserve existing and future blog images without relying on unverified deployment-persistent filesystem behavior.
- **Exact tasks:** Validate exported `articleImages`; decode base64 to bytes; import image IDs/content type/size; preserve external and relative image URLs; translate `firestore-image:<id>` references to the new image endpoint at the presentation boundary; verify content-type and published/draft access behavior; test Hostinger file persistence separately before considering file storage.
- **Files modified:** `src/lib/blogImages.ts`, `src/components/BlogFeaturedImage.tsx`, `src/components/ArticleView.tsx`, and the article editor upload handling.
- **New files:** Image route handler/repository from Phase 4; optional local-only image audit script.
- **Packages:** No extra package proposed beyond `mysql2`; object-storage SDK only if a separately approved durable object store is selected.
- **Expected output:** Existing images render from MySQL-backed WebP responses; new uploads and deletes remain atomic with article changes.
- **Testing procedure:** Compare source/target image IDs and byte lengths; decode and serve samples; verify HTTP 200, `image/webp`, caching, missing-image fallback, draft authorization, max-size/type checks, and behavior after a staged build/restart.
- **Potential risks:** Firestore image docs may be orphaned; MySQL size/backup use may grow; a file directory may be replaced during deployment; user-hosted external image URLs can fail independently.
- **Rollback:** Keep source image docs untouched; temporarily restore old image loader/build and redeploy if target image responses fail.
- **Completion criteria/status:** **Preparation in progress.** Export validation accounts for all 33 images with no orphans; Hostinger import, serving, draft-preview, and restart/deploy checks remain pending.

### Phase 6 — CMS and Frontend Integration

- **Objective:** Keep the current UI while changing persistence from Firestore to the new API/repositories.
- **Exact tasks:** Route only blog article CRUD/listing and blog images through the new API when explicitly enabled; preserve the rich editor, Markdown compatibility, create/edit/delete, draft/publish, and image upload/delete. Keep inquiry, page-SEO, and `cmsMetadata` operations on their existing Firestore paths.
- **Files modified:** `src/app/admin/page.tsx`, `src/components/CmsAdminModal.tsx`, `src/components/PageSeoPanel.tsx`, `src/components/ContactSection.tsx`, `src/components/BlogListingClient.tsx`, `src/components/BlogPostClient.tsx`, relevant blog helpers, and privacy/cookie/data-deletion pages.
- **New files:** Focused component/API tests and any typed request/response helpers.
- **Packages:** Existing UI/editor/EmailJS dependencies remain; add only test packages approved for the test strategy.
- **Expected output:** Same CMS appearance and visitor flows, with data reads/writes routed through Hostinger.
- **Testing procedure:** Exercise admin article CRUD/status/image editing, inquiry submit/status/email retry, page SEO edit/live preview, public search/category filtering, empty/loading/error states, and mobile layouts.
- **Potential risks:** UI may regress if response shapes or errors drift; duplicate inquiry submissions; an initialization race could overwrite migrated posts.
- **Rollback:** Switch back to the last Firebase-backed build; the old Firestore data remains available and untouched.
- **Completion criteria/status:** **Preparation in progress.** Article UI paths are wired behind the backend flag; inquiry/page-SEO behavior remains on Firestore. Browser and Hostinger tests are still required.

### Phase 7 — Authentication and Security

- **Objective:** Retain Firebase Auth while making Hostinger APIs enforce authorization server-side.
- **Exact tasks:** Keep email/password, Google sign-in, sign-out, password-reset UX, and authorized admin UIDs; verify Firebase ID tokens in server handlers; move the authoritative UID allowlist to non-public server configuration; keep client checks only for UI; validate every field and allowed transition; protect DB credentials; restrict CORS/origin behavior; review CSP and logs for PII/secret leakage.
- **Files modified:** `src/lib/adminAuthorization.ts`, `src/components/CmsAdminModal.tsx`, `src/app/admin/page.tsx`, `src/lib/server/auth.ts`, `.env.example`, and Hostinger environment configuration (only during an approved deployment phase).
- **New files:** Server auth verifier and negative security tests; security checklist in deployment docs.
- **Packages:** Keep `firebase`; add `firebase-admin` if chosen for verification. No Firebase Auth user export/password migration is needed because Auth stays.
- **Expected output:** Firebase handles identity; the server independently verifies token and UID before every admin database operation.
- **Testing procedure:** Test valid admin, non-admin, missing/expired/invalid token, tampered UID, unauthorized status change, input boundary violations, and no credentials in browser bundles/logs.
- **Potential risks:** Service-account secrets/verification config can be mishandled; `NEXT_PUBLIC_FIREBASE_ADMIN_UIDS` is present in Hostinger’s key inventory but values are masked and must not be trusted as server authorization.
- **Rollback:** Restore the previous application build; keep Firebase Auth configuration/provider setup unchanged.
- **Completion criteria/status:** **Preparation in progress.** Blog admin APIs verify Firebase ID tokens and check a server-only UID allowlist; production allowlist configuration and negative authorization tests remain pending.

### Phase 8 — SEO and URL Preservation

- **Objective:** Preserve published URL paths and metadata through the storage cutover.
- **Exact tasks:** Keep `/blog/{existing-slug}` and `/blog/`; preserve canonical URL, title/description, Open Graph/Twitter, JSON-LD, H1 page overrides, published-only sitemap and one-hour cache policy; compare all published slugs before/after; keep trailing-slash behavior; preserve fallback image for articles without a public image.
- **Files modified:** `src/lib/serverBlogPosts.ts`, `src/app/sitemap.ts`, `src/app/blog/page.tsx`, and `src/app/blog/[slug]/page.tsx`. Page SEO remains on Firestore.
- **New files:** URL/metadata comparison test and a sanitized slug manifest.
- **Packages:** No production package beyond Phase 3–4 dependencies; Playwright may be added for browser E2E if approved.
- **Expected output:** Existing canonical routes and metadata values remain stable; migrated image URLs return expected content.
- **Testing procedure:** Compare before/after sitemap URL set and metadata for representative static pages, published/draft/missing slugs; check canonical links, robots, JSON-LD, image responses, HTTP status, and redirect/trailing-slash behavior.
- **Potential risks:** Bad slug migration or cache invalidation could remove indexed URLs; static fallback posts can mask missing migrated records.
- **Rollback:** Revert the data-reader deployment and use the preserved Firestore reader while leaving Firestore untouched.
- **Completion criteria/status:** **Preparation in progress.** Blog routes/sitemap use the selected backend; slug/metadata parity has not yet been compared against the imported database.

### Phase 9 — Testing and Bug Fixing

- **Objective:** Verify migration correctness and production behavior before cutover.
- **Exact tasks:** Build a source/target comparison report; test counts, IDs, field checksums and image byte lengths; run unit/integration/API/security tests; perform full browser journeys; test recovery from a DB dump; record performance/error evidence; resolve defects and rerun affected tests.
- **Files modified:** Test files, test scripts, and only directly related defects in files listed above.
- **New files:** `tests/unit/`, `tests/integration/`, `tests/e2e/`, test configuration, and `docs/migration/final-test-report.md`.
- **Packages:** Recommended `vitest` for unit/integration tests; `@playwright/test` for browser journeys only if approved; isolated MySQL fixture/test database. No tests exist currently.
- **Expected output:** Reproducible pass/fail report with source/target counts, URL parity, image checks, and restore evidence.
- **Testing procedure:** Run focused tests, full production build (`npm run build`), lint after confirming the existing `next lint` command works with installed Next 16, and Playwright journeys for contact/CMS/blog/SEO. Never use real inquiry PII in test fixtures.
- **Potential risks:** No existing behavior baseline or automated tests; production-only differences (Hostinger Node version, DB limits, OAuth domains) may not appear locally.
- **Rollback:** Do not proceed to deployment on any failed gate. Restore code to previous deploy and keep Firestore as source.
- **Completion criteria/status:** **Partially validated locally.** TypeScript, production build, five importer tests, and private-export validation passed. Live DB/API, browser, authorization-negative, and restore tests remain pending.

### Phase 10 — Hostinger Production Deployment

- **Objective:** Deploy the verified app/API/schema to the existing Hostinger Node.js site without losing current behavior.
- **Exact tasks:** Confirm plan/Node.js eligibility, current build settings and domain; verify latest account file backup plus a separate verified MySQL dump; apply schema to the production DB; construct the complete environment-key set without using masked values; deploy with an explicit summary; poll build to completion; smoke-test home/contact/admin/blog/images/SEO/sitemap; check runtime logs; observe after release. DNS should remain unchanged because the domain is already on Hostinger.
- **Files modified:** No additional source files beyond Phases 3–9; deployment settings and Hostinger environment values are operational changes.
- **New files:** `docs/migration/hostinger-deployment.md` and the final runbook/checklist.
- **Packages:** No new package beyond the approved application/test dependencies.
- **Expected output:** Verified Node.js deployment using MySQL; Firebase Auth continues to work; Firebase data remains available for rollback.
- **Testing procedure:** Poll build status; request live pages and APIs; sign in using both existing auth methods; verify data writes, image responses, metadata and runtime logs. Confirm backup and restore points before and after deployment.
- **Potential risks:** Deployment overwrites site contents; plan/runtime/build settings may differ; environment replacement can delete unknown keys; live DB outage or wrong credentials can break pages.
- **Rollback:** Redeploy the previous build and restore previous environment settings from a trusted source; route reads/writes back to Firestore if needed. Do not delete the Hostinger DB or Firestore data.
- **Completion criteria/status:** Pending all prior phases and explicit production deployment approval; smoke tests pass and rollback path is available.

### Phase 11 — Blog Firestore Dependency Cleanup (future, approval required)

- **Objective:** Remove only the blog Firestore paths after a verified cutover. Retain Firestore for inquiries, page SEO, and CMS metadata, and retain Firebase Auth.
- **Exact tasks:** Remove or retire only the Firestore blog article/image readers and writers after stable cutover; keep Firestore SDK/config/rules required by remaining collections and Firebase Auth; remove Storage rules/config only after confirming no live Storage objects or code consumers; keep exported Firebase backups for the agreed retention period.
- **Files modified:** `package.json`/lockfile, `src/lib/firebase.ts`, Firestore data helpers, affected components/pages, `firebase.json`, `firestore.rules`, `storage.rules` (conditional), `next.config.mjs`, `.env.example`, `README.md`, and privacy/cookie/data-deletion pages.
- **New files:** Final migration/deployment/test documentation and retained backup manifest (no raw data committed).
- **Packages:** Keep `firebase` because Auth remains; remove `firebase-admin` only if it was introduced solely for export and the final Auth verifier no longer needs it. Keep `mysql2`.
- **Expected output:** No Firestore reads/writes for blog articles/images; Firestore inquiry/page-SEO/CMS-metadata behavior and Firebase Auth remain operational.
- **Testing procedure:** Search source/build output for Firestore/Storage imports and calls; run full tests/build; test both auth providers, all CMS functions, contact/EmailJS flow, images, sitemap, SEO, and server-side authorization on Hostinger.
- **Potential risks:** Removing rules/config too early blocks rollback; Auth CSP/environment may be removed accidentally; unknown Storage objects may become inaccessible.
- **Rollback:** Keep original Firestore rules and exported backup outside the cleanup commit; revert cleanup and redeploy the Firestore-backed version if any regression appears. Never delete remote Firestore data as part of this phase.
- **Completion criteria/status:** Pending post-cutover verification and explicit approval. The app keeps Firestore runtime access for the remaining approved collections; Firebase Auth still works; original Firebase data remains retained.

## 7. Current deliverables and remaining gates

- **Private export:** Local export and manifest live outside Git. Do not copy raw inquiry data or credentials into the repository.
- **Local migration tooling:** `scripts/migration/import-blog-data.mjs` validates the export and has an explicitly guarded MySQL write mode. The Hostinger database has not been created or written to.
- **Schema and app code:** Blog-only schema, API routes, and backend selection are implemented locally. The backend flag still defaults to Firestore.
- **Validation report:** Typecheck, production build, five importer tests, and source-export validation passed. Hostinger database/API/browser tests and restore evidence are outstanding.
- **Remaining deliverables:** Source/target slug and field parity report, tested deployment/restore runbook, and final go/no-go report after an approved cutover.

## 8. Phase approval record

| Phase | Status | Approval / evidence |
|---|---|---|
| 1 — Existing Project Audit | Completed (read-only) | Source/config/Hostinger inventory; no source or account changes. |
| 2 — Firebase Data Backup | Partially complete | Private JSON export verified (33 articles, 33 images, 1 inquiry, 0 page-SEO records, 1 CMS metadata record); native backup and Storage inventory remain. |
| 3 — MySQL Database Architecture | Local preparation | Blog schema/importer prepared; Hostinger engine/capacity/database not verified. |
| 4–9 | Local implementation/validation in progress | Blog-only app changes exist; live DB/API, browser, security-negative, parity, and restore validation remain. |
| 10–11 | Not started | Require verification and explicit approval; Firestore remains intact and active for all current data. |

**Next gate:** Finish local review/validation. Do not create the Hostinger database, import data, change Hostinger environment variables, deploy, switch the backend flag, or delete Firebase data until the remaining prerequisites are verified and the user explicitly approves those operations.
