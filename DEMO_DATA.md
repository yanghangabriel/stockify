# NovaTech Supplies demo data

This is a manual portfolio setup guide. It is not a seed script and it does not connect to or write to any database. Use a disposable, non-production workspace and enter records through the Stockify admin UI. Do not use real customer details.

## Workspace and storefront

- Workspace: `NovaTech Supplies`
- Storefront slug: `novatech-demo`
- Storefront: enabled only in the disposable demo workspace
- Use a short description such as “Thoughtful tools for modern workspaces.”

## Categories

| Category | Products |
| --- | --- |
| Computer Accessories | Wireless Mouse, Mechanical Keyboard, USB-C Hub |
| Workspace | Laptop Stand, Monitor, Desk Lamp |
| Audio & Video | Wireless Headphones, Webcam |

## Warehouses

Create both warehouses before adjusting inventory:

- `Central Demo Warehouse` — `Nova City`
- `North Demo Warehouse` — `North District`

## Products and starting inventory

Prices and cost prices are fictional and in the workspace's configured currency. Inventory quantities live in Inventory records, not on Product. Enter the two warehouse quantities separately. For each positive starting quantity, use an `IN` inventory adjustment so the stock movement history agrees with the resulting inventory. Leave zero rows at zero.

| SKU | Product | Price | Cost | Min stock | Central | North | Published | Suggested description |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| NOV-MOU-001 | Wireless Mouse | 24.90 | 12.00 | 8 | 14 | 10 | Yes | Quiet wireless mouse with adjustable sensitivity and a compact receiver. |
| NOV-KEY-001 | Mechanical Keyboard | 79.00 | 43.00 | 5 | 4 | 0 | Yes | Compact mechanical keyboard with tactile switches and a detachable cable. |
| NOV-HUB-001 | USB-C Hub | 49.50 | 27.00 | 6 | 0 | 0 | Yes | Multi-port USB-C hub for monitors, accessories, and everyday desk setups. |
| NOV-STN-001 | Laptop Stand | 34.00 | 17.00 | 4 | 7 | 4 | Yes | Adjustable aluminium stand that raises a laptop for a more comfortable desk. |
| NOV-AUD-001 | Wireless Headphones | 129.00 | 76.00 | 5 | 3 | 4 | Yes | Over-ear wireless headphones for focused work and calls. |
| NOV-MON-001 | Monitor | 249.00 | 181.00 | 3 | 2 | 0 | Yes | 27-inch productivity monitor with an adjustable tilt stand. |
| NOV-CAM-001 | Webcam | 59.00 | 31.00 | 4 | 6 | 0 | No | Full HD webcam with an integrated privacy shutter. |
| NOV-LMP-001 | Desk Lamp | 39.00 | 18.00 | 3 | 5 | 0 | No | Dimmable task lamp with a flexible neck and warm or cool light. |

The starting totals are 59 units: Mouse 24, Keyboard 4 (low), Hub 0 (out), Stand 11, Headphones 7, Monitor 2 (low), Webcam 6 (draft), and Lamp 5 (draft). The published catalogue has healthy, low-stock, and out-of-stock examples. The two unpublished products have inventory but should not appear in the public catalogue.

## Inventory movement examples

To create useful movement history while preserving the totals above, use these sequences instead of a single opening adjustment for the named products:

- Keyboard, Central: `IN 6`, then `OUT 2` → 4.
- Headphones, Central: `IN 4`, then `OUT 1`; North `IN 4` → 3 + 4 = 7.
- Monitor, Central: `IN 4`, then `OUT 2` → 2.
- Enter the other positive quantities as `IN` movements.

Use notes like `DEMO opening stock` and `DEMO sample issue`. StockMovement is product-scoped in the current schema and does not record a warehouse ID, so the inventory table is the source for the per-warehouse split.

## Suppliers and purchase orders

Use fictional supplier data only:

| Supplier | Contact | Email | Phone | Address |
| --- | --- | --- | --- | --- |
| Nova Circuit Wholesale | Demo Supplier Desk | orders@circuit.example.test | +1 555 010 0140 | 10 Sample Way, Nova City |
| Orbit Office Goods | Demo Supplier Desk | orders@orbit.example.test | +1 555 010 0175 | 25 Example Road, North District |

Suggested purchase orders (do not receive them unless you also update the inventory totals):

- `Draft`: 12 Wireless Mouse at 11.50 each, Nova Circuit Wholesale.
- `Pending`: 6 Laptop Stand at 16.00 each, Orbit Office Goods.
- `Approved`: 8 USB-C Hub at 26.00 each, Nova Circuit Wholesale.

These statuses follow the current purchase order workflow. Keep the approved order unreceived for the inventory totals above. If you demonstrate receipt later, add the received quantity to the selected warehouse and update the totals in your own notes.

## Storefront and demo orders

Publish the six products marked `Yes`, enable the storefront, and confirm that the draft Webcam and Desk Lamp stay hidden. Upload only portfolio-safe images to the private product image bucket; otherwise the built-in broken-image fallback is suitable for showing the rest of the layout.

The original PNG assets are in `apps/storefront/public/demo-products/`. The admin demo loader uses the JPEG copies in `apps/web/public/demo-products/` for uploads to the private product image bucket. Run **Attach demo photos** in the demo workspace. The loader appends each photo, preserves the current primary image, and skips photos it already attached. Use **Set primary** to choose the image shown on storefront product cards.

For checkout, use only synthetic values:

- Name: `Portfolio Demo Customer`
- Email: `demo.customer@example.test`
- Address: `100 Demo Lane, Nova City, Example District, 00000`
- Phone: leave blank

Create sample orders through the storefront, not direct database inserts. Try one simulated success, one failure, and one cancellation. Those outcomes remain demo statuses; a simulated success does not set an order to `PAID` or allow fulfillment. An admin can cancel a pending order. Do not label simulated orders as real completed sales.

## Suggested setup order

1. Create the disposable workspace and the two warehouses.
2. Create the three categories, suppliers, and eight products.
3. Add the product inventory quantities and movement examples.
4. Create the three purchase orders and leave them in their listed statuses.
5. Add safe product images if Storage is configured, then publish the six public products and enable the storefront.
6. Browse `/<storefrontSlug>`, place synthetic demo orders, and capture portfolio screenshots only after checking that no real user data is visible.

This guide does not verify live Supabase connectivity, migration state, image bucket policy, or authenticated admin access. Those remain separate setup and QA checks.
