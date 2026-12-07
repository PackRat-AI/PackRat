# Packs, gear and trips: lists, cards and detail screens

How a hiker browses and reads their packs, the gear catalog, pack templates, trips and their profile: what each list shows, what each card says at a glance, and what each detail screen leads with.

## The model in one paragraph

Every object in PackRat has one card and one detail screen, and the two agree. The card answers "which one is this and is it the one I want?" in a single glance: a picture or icon, a name, and the one or two numbers that matter for that object (weight for packs and gear, dates and place for trips). The detail screen opens with a header that repeats those facts larger, then a summary of the numbers, then the contents grouped the way a hiker thinks about them, with the main action always one tap away. Cards in a list share a single shape, spacing and type scale across the app, so a pack, a template and a trip feel like members of one family.

## Packs list

Packs appear as a vertical list of cards, newest activity first. Each pack card shows the pack name, its category, the total weight with base weight beside it, the item count, and a weight bar that splits the pack by category. A pack with a photo shows it as a leading thumbnail; one without shows its category icon on a tinted tile. Public packs carry a small public badge. Long-pressing a card offers the pack's quick actions (open, duplicate, share, delete).

## Pack detail

The pack opens on a header with the name, category and owner, followed by a weight summary: total, base, worn and consumable weight, and a category breakdown chart. Below that, items are grouped by category, each group headed by its name and subtotal weight. The primary action, adding an item, sits in a floating action button. Packing mode turns each item into a checklist row with progress shown at the top.

## Pack item card and detail

An item row shows a thumbnail or category icon, the item name, its quantity and per-item weight, and badges for worn and consumable. Tapping it opens the item detail: a large image, the name and brand, then a facts section (weight, quantity, category, worn, consumable), notes, and the catalog listing it came from if any. Edit and delete live in the top bar.

## Gear catalog

The catalog is a searchable list with category filter chips under the search bar. Each catalog card shows the product image, name, brand, weight and price, and rating when known. The catalog item detail opens on a full-width image, then name, brand, price and rating, then specs, description, reviews and where to buy. Adding to a pack is the primary action, pinned at the bottom.

## Pack templates

Templates use the same card as packs, with a template badge and the number of items it adds. The template detail mirrors pack detail: header, weight summary, items grouped by category. Template items use the pack item row and the same item detail. Creating a pack from the template is the primary action.

## Trips list

Each trip card leads with the destination, then the dates, the linked pack and its weight, and a status (upcoming, in progress, past). Upcoming trips sort first.

## Profile

The profile opens on the hiker's avatar, name and handle, then a row of their stats (packs, trips, total gear weight logged), then grouped settings rows. Sections are separated by headings, not lines.

## What the user controls

- Which category a catalog list is filtered to, and the search text.
- Whether a pack is shown in packing mode.
- The weight unit every card and summary uses.

## What this feature does not do

- No grid view or user-chosen list density.
- No swipe actions on cards; quick actions live behind a long press.
- No custom themes or per-pack colours.
- No change to what data each object holds; only how it is presented.
