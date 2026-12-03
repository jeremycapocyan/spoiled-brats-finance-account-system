# Spoiled Brats - coffee shop finance & inventory

A Next.js application for a single kiosk, built for PHP and Asia/Manila. Real business records start blank. The separate **Explore sample workspace** uses clearly labeled fictional browser-only records.

Production: https://spoiled-brats-finance-account-syste.vercel.app/. A dedicated Supabase database and Production environment are configured; the approved owner completes access through the invitation email. See [DEPLOYMENT.md](DEPLOYMENT.md) for current verification status.

## Operations and payroll update

The implementation adds promo vouchers, manual/Senior/PWD discounts, paid gift credit, replenishment and operating budgets, mixed-drink profit projections, employee PIN access, reviewed hourly/daily payroll, on-duty order attribution, opening cash and shared-drawer closing reports. Confirm VAT status and configure real employee permissions/rates before use. The update is deployed to the production URL above. See [DEPLOYMENT.md](DEPLOYMENT.md) for verification and owner setup. New installations must apply all migrations in order; the existing coffee-shop database is already upgraded.

Payroll becomes an expense when paid. Gift credit is a liability until redemption. Budgets earmark actual Cash/GCash/Bank balances; uncollected customer tabs never become spendable reserves. Keep replenishment, operating profit, outstanding payroll and customer debt distinct when reviewing finances.

## Run

Use Node.js 24 and npm.

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:3100. Without database configuration, the blank workspace and isolated sample remain available. Live saving requires a configured Supabase project and an administrator account. No live financial records are stored in browser storage.

```powershell
npm test
npm run typecheck
npm run build
npm start
```

This workspace includes its own ignored development dependencies. The source archive includes the package lockfile; run `npm ci` when installing it on another machine. The application does not depend on the Gardens workspace.

## First-time setup

1. Configure the private database and sign-in according to [DEPLOYMENT.md](DEPLOYMENT.md).
2. Settings: enter the shop name, target margin, and expense categories.
3. Daily expenses -> Cash movement: record the opening Cash, GCash, and Bank balances on your starting date. Opening balances are not sales or profit.
4. Inventory: create ingredients/packaging and packaged stock items. Use grams, milliliters, and pieces as base units. A 1 kg bag contains 1,000 g; a case of 24 bottles contains 24 pieces.
5. Stock levels -> Opening stock / adjustment: record the quantities already owned and their total purchase costs. This does not record a new cash payment. For newly bought stock, use **Stock purchase** instead.
6. Create menu products and selling prices. Link each packaged product to its stock item. Add one coffee recipe per flavor/size, including ingredients, cup, lid, and other tracked packaging.
7. Use **Open POS** for individual paid orders, or enter daily product quantities and payment splits manually. Stock is deducted automatically. One sales sheet is allowed per date. Days containing POS receipts are locked against manual sales edits and backup replacement to protect paid receipts.
8. Record operating expenses, wastage, and complimentary usage. Reconcile closing account balances. Use Financial reports for date-filtered PDFs; Settings for CSV and finance backups.
9. Time tracker: register employees and schedules, send invitations when ready, and download the kiosk QR. Employees choose their own password and private six-digit PIN. Scanning alone never punches attendance.

Examples appear in Settings and placeholders. Real menu names, ingredient quantities, balances, staff, and transactions are never preloaded.

## Café branding, users, and POS

### Install on Android, iPad, or PC

Open `/install` for device-specific steps. The app has a branded manifest, PNG icons and standalone window mode; it launches directly into `/pos`. Android uses Chrome's Install action, iPad uses Safari's Share → Add to Home Screen (Open as Web App), and Windows supports Chrome/Edge installation. The in-app Install button opens the browser's native prompt when available and otherwise shows manual steps. Installation is optional and does not change account permissions. Devices share the existing Supabase records after signing in.

Use either tablet as the cashier, then open its paired customer display link on the PC's second monitor. Keep the cashier app open during service. Live sales and cross-device display updates require internet. A connection banner appears when offline and live payment confirmation is disabled; no offline sales are queued and no financial APIs are stored in a service-worker cache. Sample data remains browser-local, so samples on different devices are separate. Installation and tablet acceptance must be completed on the actual devices by their owner.

The supplied Spoiled Brats Café logo is preserved in `public/brand/logo-original.png`. Charcoal and pale yellow set the palette; local, openly licensed Lobster Two headings echo the script lettering. The original logo font has not been identified. Its original lettering remains in the image, while forms and figures use a readable sans serif.

- **Users & roles:** the owner invites people by email, assigns Administrator, Cashier, Finance Viewer, or Employee access, and can disable accounts. Owner access is protected. Administrators manage finance, inventory and attendance; cashiers use POS and their recent receipts; viewers can read finance/inventory and export financial PDFs; employees see their linked attendance. Creating an employee record with the same email links it to the invited account. No role is assigned from browser metadata or public signup.
- **POS:** `/pos` uses the live menu, current prices and recipes. Confirm payment only after receiving funds; the application does not process payments. Cash, GCash and Bank can be split, with cash tender/change. A paid checkout validates combined ingredient usage and atomically saves the daily sales totals, inventory effects, immutable receipt and audit entry. Retries reuse the checkout identifier. An unresolved network failure should be retried before starting another order; check Recent receipts if uncertain. Receipts can be printed and are management receipts, not tax invoices. Refunds, receipt voids and payment processing are outside this update's scope; resolve a mistaken live receipt with the owner before making any ledger correction.
- **Sample POS:** `/pos?sample=1` uses the same browser-only sample workspace as `/?sample=1`. Paid sample orders update its fictional income and stock, never live records. Recent sample receipts are separate browser records. Resetting the sample tracker also clears its POS/user examples.
- **Customer display:** from POS, use **Customer display → Open customer window** for a second monitor. Move the window to that monitor and select full screen. For a tablet/phone, choose **Create display link** and scan the QR. A signed-in cashier/admin can also pair a sample display. Links use a random capability in the URL fragment, expire after eight hours, and can be disconnected. Pairing again revokes the previous device link. Keep the link at the counter. The server stores only its hash and a whitelisted order snapshot; only configured public barista names and order details appear; private staff records, costs, credentials and finance data remain hidden. Updates arrive approximately every two seconds; stale orders clear after 90 seconds. Keep the cashier POS open. Reopening the customer window reconnects it to the current cashier session.

The custom POS is connected to this tracker. Loyverse synchronization has not been added; do not enter the same sale in the daily sheet a second time.

## Customer tabs and money tracking

Use **Money & receivables** to see recorded Cash on hand, GCash, Bank, available funds, and amounts customers still owe. Funds plus receivables includes unpaid debts and is neither spendable cash nor profit/net worth. Count accounts at closing and use reconciliation to check differences; wallet/bank amounts are not automatically synchronized with providers. Customer statements show current balances, while financial reports use their selected end date.

In POS select or add a customer. **Park order** saves an editable shared draft per person without recording sales, reserving inventory, or moving money. Resume it from **Customers & tabs**; prices and stock are rechecked, and conflicting edits must be refreshed. **Serve / put on tab** records the order and consumes stock exactly once. Enter any payments already received across Cash, GCash and Bank; the unpaid remainder becomes a customer receivable. Walk-in sales remain fully paid. Never enter these orders again in a manual daily sheet.

Cashiers and administrators can collect partial, full or split repayments. Collections pay the oldest outstanding charges first, increase the specified payment accounts on the collection date, and do not create new sales or use stock. Cash received above the cash portion is change, not extra income. Print initial receipts, collection receipts and customer statements from the relevant view. Administrators can enter dated **opening debts** from the prior notebook without adding sales or consuming stock. There are no due dates or overdue labels; outstanding age is shown in days. Archive customers to preserve history; archived customers may repay but cannot receive new credit.

Posted orders, opening debts and collections are immutable in this release. Refunds, write-offs and reversal/correction workflows are not included. Verify amounts before confirming. If a network request fails, retry the same action before changing its details and check the ledger if uncertain. Duplicate operation identifiers cannot post a second transaction; simultaneous payments and shared draft changes use revision checks. If a save succeeds but refreshing fails, the interface reports that it was saved and requests a refresh rather than reposting it.

Backup exports now use `spoiled-brats-finance-v2`, including customers, charges and collection allocations. Old v1 backups are converted with empty customer ledgers. Workspace replacement is unavailable once POS receipts, receivable charges or collections exist; use provider backups for full recovery. Parked drafts, receipt snapshots, audit history and staff data require a database backup. The separate sample workspace includes fictional unpaid orders, opening debt, split repayments and a parked draft. Existing browser samples can be reset to load the new examples; this never changes live records.

## Calculation rules

- Store money in integer centavos. Ingredient quantities use up to six decimal places internally; pieces must be whole numbers.
- Stock uses **daily weighted-average cost**. Positive stock additions and purchases precede consumption on their business date. Each sale uses its saved recipe version. Product prices and new recipes do not rewrite old sales amounts or recipe usage.
- Cost of goods sold includes ingredients and packaging consumed by recorded sales. Unsold purchases remain in inventory. Negative count adjustments, waste, and complimentary stock movements reduce operating profit separately at their calculated stock cost.
- Sales - cost of goods sold = gross profit. Gross profit - operating expenses - stock reductions = estimated operating profit. Equipment payments, owner funding, withdrawals, and account transfers stay outside operating profit. Depreciation and tax calculations are excluded.
- Zero-revenue coffee sale lines can record complimentary cups with automatic recipe deductions; their cost is then included in cost of goods sold. Do not also record their ingredient usage as a stock adjustment.
- Potential sales and profit on product cards are projections from unsold stock, not actual income. Markup = profit / cost; margin = profit / selling price. Suggested price rounds up to a whole peso using the chosen target margin.
- Individual coffee capacities share the same ingredients. Use the combined Cup Planner for a mixed flavor plan. Restock target = owner-entered daily usage × (lead days + safety days), rounded up to whole purchase packs after subtracting stock on hand. No demand is invented.
- Corrections replay inventory through later days. A save that creates any negative stock is rejected entirely. Enter opening stock/purchases before sales and never remove a purchase still needed by later usage.
- Finance is stored as a versioned JSON document in PostgreSQL. The server validates the whole proposed state and replays its inventory, then a service-only database function commits the state, operation identifier, revision, and audit snapshot atomically. Optimistic revision checks prevent lost updates across devices. Small-shop scope is intentional; this is not a general-purpose ledger or high-volume POS.
- Financial PDFs are generated from the current report state, not immutable closed accounts. Later corrections can change future exports. Reconciliation differences are recomputed against the current ledger.

## Attendance rules

- Official clock timestamps come from PostgreSQL, not device time. One shift per employee per Manila start date; one open shift at a time. Time Out closes the open shift even after midnight.
- Timesheets support up to 31 days, count completed elapsed minutes less manually entered unpaid breaks, and flag open shifts, missing attendance, late arrival, and undertime. They do not calculate pay, leave entitlements, or overtime compensation.
- Admin corrections require reasons, reject overlapping/future punches, and create audit entries. Voiding retains the record. Schedule versions preserve earlier dates; changes to existing employees take effect today or later. Same-day corrections replace that day's schedule version.
- Employees access only their own attendance. Their portal can record Time In/Out or set/change their private PIN. The public QR clock authenticates code/PIN without issuing a sign-in session. A QR identifies the kiosk but does not prove physical presence.
- PINs use salted scrypt; database tables and service functions are inaccessible to browser roles. Rate reservations cap failed/in-flight attempts at five per code and twenty per trusted Vercel-provided IP per 15 minutes. Outside Vercel, requests share one fallback IP bucket.

## Monitoring practices

Close and reconcile every trading day. Count high-use ingredients frequently and conduct a weekly full stock count. Review recipes and supplier prices weekly. Review profitability and cash together monthly, keep receipts by reference, separate owner money from business accounts, and download backups regularly. Restock using actual demand, supplier lead time, and a small safety allowance rather than tying up cash in excess inventory.

## Boundaries

Single kiosk; paid purchases and paid/customer-tab sales; owner/admin finance entry with cashier POS and read-only finance roles; employee attendance access. No supplier credit, tax filing, payroll, statutory calculations, bank/GCash integrations, payment transfers, refunds or write-offs. Payment entries record money already received or paid; unpaid customer amounts remain receivables.

## Validation

The automated suite covers finance calculations, unit conversion, shared ingredients, date validation, stock shortages, historical edits, PostgreSQL row policies, service function permissions, retry/revision handling, PIN rate reservations, attendance corrections, overnight shifts, and embedded-font PDF pagination. PDF fixtures are written to ignored `output/pdf/`. Browser QA covers blank/sample separation, a saved sales correction, coffee costing, mixed-cup shortages, attendance preview, and a 390-pixel mobile layout.
