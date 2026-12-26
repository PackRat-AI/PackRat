# Adding catalog gear to a pack

Takes a product a user found in the gear catalog and puts it in one of their packs, with the details that matter for that trip.

## The model in one paragraph

The catalog knows what a product is: its name, weight, brand, photo and categories. A pack knows how a user organises gear for one trip. Adding a catalog item joins the two. The user picks the pack, sets the trip details, and adds it. The item lands in the pack linked to its catalog page and to the user's Gear Inventory: if they already own it, the pack uses their own gear; if not, it is added to their inventory as well. Most adds need no typing at all.

## Choosing the pack

**Add to Pack** on a catalog item opens a picker listing the user's packs, most recently edited first, with search. Each pack shows its name, item count and weight. Packs that already hold this product show a checkmark. **New Pack** at the top creates a pack and continues with it, so a user with no packs is never stuck.

## The details

Picking a pack opens the details step, titled with the pack's name ("Add to Sierra High Route"). It shows what is being added (photo, name, brand, weight), then:

- **Quantity**: starts at one, with minus and plus buttons; the number can be typed. It never goes below one.
- **Category**: the group the item sits under in the pack, prefilled from the catalog, with suggestions from the catalog's categories and the groups already used in this pack.
- **Worn**: worn rather than carried, so it stays out of the carried weight.
- **Consumable**: used up during the trip, such as food or fuel.
- **Notes**: free text for anything trip-specific.
- **Gear Inventory**: whether the item is already in the user's inventory. If it is not, a switch, on by default, adds it there too.

Whatever field the user is typing in stays visible above the keyboard, and the keyboard can be dragged down to dismiss it.

## Already in the pack

If the pack already holds this product, the details step says so at the top and offers **Add Another**, which raises the existing entry's quantity, instead of creating a second entry. The user can still add it as a separate entry from the same screen.

## Finishing

**Add** puts the item in the pack and returns to the catalog item. A brief message confirms "Added to <pack name>" with **View Pack** and **Undo**. Undo removes the item from the pack, and from the inventory if this add put it there. **Cancel** goes back without adding anything. The catalog item's usage count goes up by one, so popular gear shows how many packs it appears in.

## Adding from a pack

From inside a pack, **Add from Catalog** browses and searches the catalog with several items selectable at once, each with its own quantity. Confirming adds them all in one step and reports any that could not be added.

## On each platform

- **iPhone and iPad**: the picker and details step are a sheet, half height for the pack list and full height for the details. The confirmation message is a banner.
- **Mac**: the picker and details step are one sheet over the catalog window, with Return to add and Escape to cancel. Command-Z undoes the add.
- **Android**: the pack picker is a bottom sheet and the details step is a full-screen dialog with **Add** in the top bar. The confirmation message is a snackbar.

## What this feature does not do

- It does not edit the item's name, weight or photo while adding. Those come from the catalog and can be changed afterwards from the pack or the inventory.
- It does not add one product to several packs in a single step.
