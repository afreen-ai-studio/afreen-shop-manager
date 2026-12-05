# Afreen Shop Manager

A starter for one Cloudflare D1 database per shop. Each customer owns their Cloudflare account, D1 database, and Worker deployment. Free tiers have limits and can change; do not promise unlimited free hosting.

## Architecture
- One Cloudflare Worker deployment per shop.
- One D1 database bound to that Worker as `DB`.
- Separate customer deployments are the isolation boundary; do not connect two shops to the same D1 database.
- D1 Time Travel provides automatic point-in-time recovery. Confirm current retention for the customer's plan.
- Manual SQL backup: `npx wrangler d1 export shop-manager-db --remote --output=./backup.sql`.

## Setup
1. Install Node.js LTS and run `npm install`.
2. Run `npx wrangler login`.
3. Create a database: `npx wrangler d1 create shop-manager-db`.
4. Copy the returned `database_id` into `wrangler.jsonc`.
5. Apply schema: `npx wrangler d1 execute shop-manager-db --remote --file=./migrations/0001_init.sql`.
6. Set `ADMIN_PIN` and `SESSION_SECRET` with `npx wrangler secret put`.
7. Deploy with `npx wrangler deploy`.

Each shop should deploy in its own Cloudflare account. Never publish API tokens, PINs, or backup files.

## Initial milestone
Responsive dashboard shell, PIN login, product/customer/expense CRUD foundations, dashboard totals, and product CSV export. POS sales, staff roles, barcode, WhatsApp sharing, and advanced reports are later milestones. Test security, backup, and restore before using real customer data.
