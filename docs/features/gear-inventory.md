# Gear Inventory

The user's own gear closet: everything they own, in one place, with the weight, category and details that make packing for any trip quick.

## The model in one paragraph

Gear Inventory holds each piece of gear the user owns exactly once, whether or not it is in a pack. Packs draw from it: putting an owned item in a pack links to that item rather than copying it, so editing a tent's weight in the inventory updates every pack that carries it, and the inventory shows which packs each item is in. Items come from the gear catalog in a couple of taps, with the name, brand, weight, photo and category filled in, or are typed in by hand for gear the catalog does not have. Worn and consumable are decided per trip in the pack, not here, because the same jacket is worn on one trip and packed on the next.

## Starting out

The first time a user opens Gear Inventory, it already holds the gear from their packs, each piece once. Items that appear in several packs become one inventory item linked to all of them. Matching uses the catalog product where there is one, and the name otherwise.

## Browsing

- Items are grouped by category in collapsible sections. Each section header shows how many items it holds and their combined weight.
- A summary at the top shows the total number of items and their total weight, in the user's preferred units.
- Sort by name, weight, category, brand or date added. Group by category can be turned off for one flat list.
- Filter chips narrow the list by category and by status. Retired gear is hidden unless the Retired filter is on.
- Search matches name, brand, category and notes.
- Each row shows the photo, name, brand, weight and quantity, and how many packs the item is in.

## Each item

- **Name** and **category** (required).
- **Brand**, **weight** with its unit, and **quantity**.
- **Photo**: the catalog photo, or one the user takes or picks.
- **Purchase price** and **purchase date**, optional.
- **Notes**, free text.
- **Status**: Active or Retired. Retired gear stays in the inventory for the record but drops out of the main list and out of pack suggestions.
- **Catalog link**: an item added from the catalog keeps a link to its product page, so specs, retailers and similar gear are one tap away.

The item screen shows all of this, the packs the item is in (each opens the pack), and actions to edit, add to a pack, retire or delete.

## Adding gear

**Add** opens a catalog search first. Picking a result opens a short form with everything prefilled from the catalog. The user confirms quantity and anything they want to change, then saves. If the product is already in the inventory, the form says so and offers to increase the quantity instead. A **Add it manually** row at the end of the search results opens the same form empty, carrying over whatever the user had typed as the name.

Gear bought from the Shopping List lands here automatically when the user marks it purchased.

## Adding gear to a pack from the pack

Inside a pack, **Add** offers **From Gear Inventory**, **From Catalog** and **New Item**. From Gear Inventory opens the user's gear grouped by category, with search and the same category filter chips. Gear already in this pack shows as added and cannot be picked twice. The user ticks as many items as they like, and the button shows how many are selected ("Add 4 Items"). Confirming adds them all with quantity one, each sitting under its inventory category. Worn, consumable and quantity are then set per item in the pack. Retired gear is not offered.

On the Mac, gear can also be dragged from the inventory onto a pack in the sidebar.

## Acting on items

- **Add to pack**: opens the pack picker. The item joins the pack linked to this inventory item.
- **Edit**: every field above.
- **Duplicate**: makes a copy to edit, for a second of something similar.
- **Retire** and **Restore**.
- **Delete**: removes the item, with Undo available right after. Packs that carried it keep their own entry for that trip.

Several items can be selected at once to add them to a pack, change their category, retire them or delete them.

## On each platform

- **iPhone and iPad**: a list with category sections. Swipe left to delete, swipe right to add to a pack, touch and hold for the full menu. Edit selects several items, and the actions appear in the bottom toolbar. Undo appears in a brief banner after a delete.
- **Mac**: a sortable table with columns for name, category, brand, weight, quantity and packs. Selecting a row shows its details in an inspector beside the table. Right-click for the full menu, Delete removes the selection, and Command-Z undoes. Command-N adds gear.
- **Android**: a list with sticky category headers and a row of filter chips. The floating action button adds gear. Touch and hold starts selection, and the top bar shows the count and the actions. A snackbar with Undo follows a delete.

## Empty state

With no gear in the inventory or in any pack, the screen says what it is for and offers **Search the catalog** and **Add it manually**.

## What this feature does not do

- It does not scan barcodes or import lists from other apps.
- It does not track gear condition, maintenance or usage history.
- It does not share the inventory with other people.
- It does not set worn or consumable on gear; those belong to each pack.
