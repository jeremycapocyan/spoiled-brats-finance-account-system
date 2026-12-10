# Deployment: new Supabase project + Vercel

## Four-digit employee codes

Deploy the code-compatible application first, then apply `supabase/migrations/202612110005_employee_codes.sql` once to the coffee-shop database. This assigns unique four-digit numeric codes to existing employees and changes the default for new employees. Existing employee UUIDs, PIN hashes, attendance, payroll and permissions are preserved. Codes are identifiers; private PINs remain six digits and existing rate limits still apply. Old ten-character IDs are accepted by the application only for rolling-deployment compatibility; after migration, employees must use their new code from **Time tracker → Employees**. Refresh all POS and kiosk devices.

Validation: all 58 tests, TypeScript and the production build pass, including code uniqueness, leading zeros, legacy-ID rollout validation, unchanged linked records, stable codes after employee edits, restricted allocator access and capacity exhaustion. No fictional employees or attendance should be inserted into production for verification.

Production verification on December 11, 2026: commit `3cd259a` reached Vercel Ready (`4YNU4i5KYSj3Ny5wJxrRcnhmhUy6`). Migration `202612110005_employee_codes.sql` was applied once to `spoiled-brats-db`. The existing employee was converted to four digits; the combined fingerprint of employee details excluding code, finance, operations/payroll, PIN records, attendance and permissions matched before and after. The authenticated employee register showed the new short code, and the live POS input showed a numeric keyboard hint and four-digit placeholder. No employees, PINs, attendance punches or financial transactions were created for verification.

## Mobile orientation layout fix

The responsive stylesheet keeps the POS order and checkout in document flow, uses drawer navigation through 1024px, wraps controls, and limits dialogs to the available viewport with safe-area padding. Tables retain horizontal scrolling within their own containers. This update requires no database migration or environment changes.

Browser viewport checks covered 320×568, 390×844, 667×375, 844×390, 932×430, 768×1024, 1024×768 and 1366×768. Dashboard and POS had no page-level horizontal overflow. A fictional sample checkout completed after rotating the open payment dialog; payroll dialogs, the install guide and customer display were also checked. TypeScript and the production build pass. These are browser simulations, not physical Android/iPad installation tests. No live financial or employee records were changed.

## Operations and payroll upgrade

Apply `supabase/migrations/202612040004_shop_operations.sql` **once, before deploying the operations update**. It adds empty operations records, private staff permissions, hashed employee sessions and protected expense records. It preserves existing finance, attendance, customer tabs and receipts; no fictional production records are inserted. The new UI requires this migration. Never re-run earlier migrations.

After the migration, deploy the matching source revision to the existing coffee-shop Vercel project and refresh all POS devices. Keep Gardens unchanged. If database access is interrupted, retain the update on a `codex/` branch and keep production on the existing main revision until migration access returns.

Owner setup after deployment:

1. In **Time tracker**, create real employee records and invite/link their email accounts, including an employee record for the owner if the owner handles POS orders. Matching account emails link automatically. Each person signs in by email and sets their own six-digit PIN.
2. In **Operations & payroll → Staff access**, explicitly enable transaction and/or expense permissions and choose a public display name. Permissions start disabled. PIN sessions give personal-record and assigned POS access only, even for an employee linked to an administrator account. End administrator email sign-in on shared POS devices after setup.
3. Confirm the shop's registration-based VAT status under **Discounts** before using Senior/PWD. VAT mode treats menu prices as VAT-inclusive at 12%. Enter verified beneficiary details and eligible personal quantities. One policy applies per item; compare promotional benefits rather than stacking discounts. Management receipts do not establish BIR POS registration.
4. Activate **Funds** when ready. Existing money remains unallocated; move opening budgets deliberately. New payments split proportionally using the finance ledger's daily weighted-average cost, including later customer collections. Supplier-cost corrections can rebalance earmarks and are logged. Opening debts with unknown costing remain unallocated. Budget deficits warn without inventing money.
5. Set each employee's effective hourly/daily rate and standard paid hours. Approve completed attendance and manually reviewed premiums/deductions. Daily pay prorates regular minutes. Excess hours do not silently become regular wages: review them and enter the appropriate additional pay. Approved payroll is immutable and unpaid until payments are recorded. Each partial payout creates one protected wage expense.
6. At the POS, unlock with code/PIN, explicitly Time In, open the shared business day with a cash count, and choose the on-duty barista. One person may be both cashier and barista. Different employees can work simultaneously. Later opening counts carry existing money forward; only first setup can add an initial float when no cash history exists.
7. Use handover reports while others continue service, and a final daily close once finished. Count cash and stock, explain discrepancies/incomplete counts, and review owner alerts. Reports snapshot already-posted transactions and never post sales/expenses again or clock employees out. Correct stock separately with a reviewed adjustment. Transaction/report cutoffs use financial revisions to reject concurrent changes.

Paid gift credit is issued only after recording money received, carries no expiry, supports partial redemption, and remains a liability until redeemed. Gift issuance is not product revenue; redemption deducts ingredients once without receiving cash twice. Use unpredictable unique gift codes and keep them private. Promotional vouchers can have dates, product restrictions and usage caps.

The existing financial export contains finance and gift-issuance records. It is not a full database backup: operations, gift balances, payroll snapshots, staff access, private PINs, attendance and audit history require a provider-level backup. Finance replacement is blocked once protected operations have been posted. Do not restore a finance-only export over payroll or voucher records.

Validated December 4, 2026: all 56 automated tests pass, along with TypeScript and the production build. Browser checks verified the sample opening count, promotional checkout, stock deduction and fund activation before the PC browser session disconnected. Payslip and closing-report PDFs were rendered and visually reviewed. Migration `202612040004_shop_operations.sql` was applied successfully on December 4, 2026 to `spoiled-brats-db`. The pre/post migration legacy finance fingerprint matched; the existing stock item and purchase were preserved. All four new tables have RLS, and anonymous execution of the business commit function is denied.

Production verification on December 4, 2026: application commit `3b38b89` was fast-forwarded to `main` and Vercel deployment `HtWj8UTSTn1SN21SN6ar1YVkKDXb` reached Ready. Authenticated owner checks passed for Funds, Discounts, Payroll, Staff access and the financial PDF download. The live POS shows code/PIN unlock and on-duty barista selection. Live finance revision remained 7 with the same legacy fingerprint after all checks; operations revision remained 0 with no vouchers, payroll runs/payments, business days or closing reports created. No fictional live records, PINs, employee accounts or payments were inserted. Owner setup remains required: real employees/PINs, assigned permissions, pay rates, confirmed VAT status, opening account balances and deliberate fund activation. Actual tablet pairing and staffed checkout require the owner’s real configured records. Gardens was untouched.

Local validation includes regression tests for accounting, concurrent/retried transactions, migration preservation, service-only data access, private payroll boundaries, discounts, gift balances, proportional allocation, stock projections and closing variances. Test database files run sequentially to limit memory. PDF samples are written under ignored `output/pdf/`. Live verification must use owner-supplied real records; do not seed samples in production.

This application is separate from Gardens. Do not use Gardens' database, Vercel project, credentials, or production records.

## 1. Install independently

Node.js 24 is required. Dependencies and build artifacts are excluded from the source archive and Git. Install them in a fresh checkout:

```powershell
npm ci
```

## 2. Create the database

Create a **new dedicated Supabase project**. In its SQL Editor, run `supabase/migrations/202611260001_coffee_shop.sql` once. It creates the empty finance workspace, employee/attendance tables, database policies, and service functions. Future migrations must be additive; do not modify an already-applied migration.

In Authentication, create/invite your own administrator user using your real email privately. After that user exists, run this bootstrap SQL with its actual Authentication UUID:

```sql
insert into public.shop_profiles(id,name,role,active)
values ('YOUR_AUTH_USER_UUID','Jeremy','admin',true);
```

No public signup grants access. Additional administrators can be provisioned deliberately using the same process. Employees are registered in the app and then invited from the employee register; they choose their own passwords. Do not create fictional live employees for testing.

### Branding, roles and POS upgrade

For an existing installation, run `supabase/migrations/202611270002_brand_users_pos.sql` once before deploying this version. It preserves all finance and attendance records, adds account roles, POS receipts and private display sessions. It marks the existing active administrator as owner only when there is exactly one. With multiple administrators, explicitly select the approved owner in SQL; never guess. For a new installation, bootstrap the owner above before running this second migration. After upgrading, the owner manages invitations and roles in **Users & roles**. No new environment variables or external services are required. Customer devices need internet access to the same HTTPS deployment.

## 3. Configure environment

Copy `.env.example` to private `.env.local` and set:

- `NEXT_PUBLIC_SUPABASE_URL`: the new project's URL.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: its publishable/anon key; not its service-role key.
- `SUPABASE_SERVICE_ROLE_KEY`: the server-only service-role key.
- `ATTENDANCE_RATE_LIMIT_SECRET`: at least 32 random bytes, encoded as hex. Generate privately with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and paste it directly into local/Vercel secrets. Never commit it or place it in a `NEXT_PUBLIC_` variable.
- `APP_URL`: the canonical production HTTPS URL, without a trailing slash. Locally use `http://127.0.0.1:3100`.

Configure Supabase Authentication Site URL to `APP_URL`, and add `APP_URL/account` to allowed redirect URLs. Add the localhost account URL only if you need local account-setup testing. Use the password-setup flow for the owner. The `/account` page accepts invited/recovery sessions and lets each user choose their own password.

## 4. Deploy Next.js to Vercel

Create a new repository from this workspace excluding ignored files, and import it as a **new Vercel project**.

- Framework: Next.js.
- Root: repository root.
- Node: 24.x.
- Install: `npm ci`.
- Build: `npm test && npm run build`.
- Output directory: leave the Next.js default.
- Add all five environment variables above to production (and separate values if you use a preview environment).

Deploy, then set the final `APP_URL` and Supabase redirect allowlist together if the URL changed. Redeploy after changing public environment variables because they are compiled into browser code. Keep `/api/attendance/clock` reachable for the QR clock; the endpoint authenticates employee code/PIN and cannot read finance. Other app APIs require an active signed-in account and role checks.

Do not use static export: attendance, authentication checks, transaction validation, and PDF generation require the Next.js server runtime.

## 5. Acceptance and backups

1. Sign in as the administrator; verify all live business records are empty.
2. Check the separate sample workspace and PDF downloads without writing fictional live records.
3. With real owner-supplied records, verify one purchase, one daily sales sheet, and one expense across two devices. The purchase payment must appear once, recipe stock must deduct once, and a stale edit must request refresh.
4. Register actual employees, invite them explicitly, and verify that employee accounts cannot open financial APIs or another employee's records. Set their PIN on their own device and print the new kiosk QR.
5. Check Time In, Time Out, overnight timesheets, and a reasoned attendance correction with actual authorized test users in a dedicated test database.
6. Download and visually review a financial PDF and timesheet. Test mobile navigation.
7. Schedule provider-level database backups according to the Supabase plan you choose. Finance JSON exports do not include employee credentials, accounts, audit snapshots, or attendance; CSV and PDF exports are not complete restore sources.
8. Rehearse restoring a provider backup into a separate test project before relying on it. Finance JSON restores require the app's format and cannot mix sample and live backups.

Monitor Vercel function errors, Supabase database/storage usage, PIN failure rates, unresolved open shifts, unexplained reconciliation differences, and owner-configured low stock. Finance audit snapshots retain historical states, so review database growth as your record count increases.

## Current delivery status

### Customer tabs upgrade

Apply `supabase/migrations/202612040003_customer_tabs.sql` once to the existing coffee-shop database before using the new application version. It adds empty customer-ledger collections to the existing finance state, shared parked orders, idempotent customer operations, and service-only transaction functions. Existing sales and receipts are retained. The legacy POS writer is retired so old servers cannot bypass customer ledgers; refresh all POS devices after deployment. No new environment variables are needed. Never run a historical migration again or seed fictional records in production.

The update passes 41 automated tests covering partial and split collections, FIFO allocations, historical balances, opening debts, draft conflicts, atomic draft checkout, receipt retries, roles and existing accounting/attendance behavior. TypeScript and the production build pass. The updated report pages were rendered and visually checked. Browser checks used fictional records to resume a draft, serve with partial GCash, and settle through Cash/GCash with cash change. Live ledger acceptance should use owner-supplied real transactions only.

The installable web app adds `/install`, `/manifest.webmanifest`, branded 180/192/512-pixel icons, and standalone launch into `/pos`. It supports Android Chrome, iPad Safari, and Windows Chrome/Edge installation without new database changes or environment variables. The installation guide and icon rendering were checked locally, and TypeScript and the production build pass. Actual home-screen installation must be completed on the owner's tablets. Live sales and cross-device display updates require internet; live payment confirmation is disabled while the browser reports offline, and no offline payments are queued.

Production application: https://spoiled-brats-finance-account-syste.vercel.app/

The Vercel project `spoiled-brats-finance-account-system` is deployed under Coach Jeremy. A separate Supabase project, `spoiled-brats-db` (`ldvyipqyqtebvzgblhir`, Tokyo), contains the applied coffee shop schema. Gardens is unchanged.

All five application environment variables are configured in Vercel Production. The Supabase URL and publishable key are browser-safe configuration; the server key and attendance rate-limit secret are private Production secrets. No private values are committed to this repository. `APP_URL` uses the production application origin above.

Supabase's default Site URL and allowed account redirect point to the production `/account` page, so invitations and recovery links can open password setup. The approved owner invitation was sent and the matching profile has active administrator access. Additional accounts are not seeded.

Verified on November 27, 2026: the configured production deployment is Ready; one empty finance workspace exists; sales, expenses, stock items, and employee records start empty; every app table has row-level security; the anonymous database role has no SELECT privilege on the finance table. The initial source passed 28 automated tests and the production build.

The owner accepted the invitation, privately set a password, and signed in successfully. Production browser checks confirmed the administrator profile, Shared workspace status, refreshed financial records, zero dashboard totals, the empty attendance workspace, and an authenticated financial PDF download (November 1-27, 2026, 21.8 KB). No sample transactions, stock, employees, or attendance were inserted into the live database during verification.

The branding, user-role and POS upgrade was deployed on November 27, 2026 (application commit `d33397b`, Vercel Ready). Migration `202611270002_brand_users_pos.sql` was applied successfully. Verification found one protected active owner, zero live products, zero sales and zero POS receipts. Both `/pos` and `/display` respond successfully in production. All 33 tests pass, along with TypeScript and the production build. Browser checks verified a fictional checkout and stock reduction, sample account creation with a selected role, and order synchronization to a second customer window. Pairing on a physical separate device and sending invitations to new real users remain owner acceptance checks; neither was simulated using live financial or staff records.

Loyverse is used by the owner for sales. Its connector has not been implemented or authorized against a live Loyverse account. The custom POS now records paid orders directly in this tracker; manual daily sheets remain available for dates without POS receipts. Avoid recording a custom-POS sale again through manual entry or a future Loyverse import.
