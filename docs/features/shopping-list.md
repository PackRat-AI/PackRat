# Shopping List

The gear the user still needs to buy, with what it costs and where to get it, until it is bought and moves into their Gear Inventory.

## The model in one paragraph

The Shopping List is a checklist of gear to buy. An item comes from the gear catalog, from a pack, or is typed in by hand. Catalog items carry their photo, weight and the retailers that sell them, sorted by price. When the user ticks an item off, it moves to a Purchased section and is added to their Gear Inventory with the price paid. Unticking it puts it back on the list and takes it out of the inventory again, so a mistaken tick is never a cleanup job.

## The list

- Items to buy are grouped by category. Each row shows the photo, name, weight, quantity and the lowest price with the retailer offering it.
- A total at the top adds up the estimated cost of everything still to buy.
- Purchased items sit in a collapsed **Purchased** section at the bottom, newest first, which the user can show, hide or clear in one go.
- Search matches name, brand and notes.
- Sort by category, price, name or date added.

## Each item

- **Name** (required), **category**, **quantity**.
- **Estimated price**: the lowest catalog price when there is one, otherwise whatever the user enters.
- **Where to buy**: for catalog items, the retailers that sell it, each opening the product page.
- **For pack**: optionally, the pack the user is buying it for.
- **Notes**, free text.

Tapping an item opens its details, with links to its catalog page and its pack, and actions to edit, mark purchased or delete.

## Adding items

- **From the catalog**: the catalog item screen has **Add to Shopping List**. If the item is already on the list, it says so and opens it instead.
- **From a pack**: an item in a pack can be added to the list, linked to that pack.
- **By hand**: **Add** opens a short form, starting with a catalog search so the details fill in, with an option to keep a typed name as it is.

## Buying

Ticking an item marks it purchased. A banner confirms it was added to Gear Inventory, with Undo. The purchase records the date and the estimated price as the price paid, which the user can change later from the inventory. If the item was for a pack, the pack's entry links to the newly owned gear.

## On each platform

- **iPhone and iPad**: a list with a round checkbox on each row, like Reminders. Swipe left to delete, touch and hold for the full menu.
- **Mac**: a list with checkboxes and an inspector for the selected item. Right-click for the menu, Delete removes, Command-Z undoes.
- **Android**: a list with checkboxes, a floating action button to add, and a snackbar with Undo after ticking or deleting.

## Empty state

With nothing on the list, the screen says what it is for and offers **Browse the catalog** and **Add an item**.

## What this feature does not do

- It does not track price changes or send price alerts.
- It does not buy anything inside PackRat; retailers open in the browser.
- It does not share the list or let several people edit it.
- It does not group items by store.
