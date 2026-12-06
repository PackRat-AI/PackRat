# Catalog item

The page for one product in the gear catalog: what it is, what it weighs, what it costs and where to buy it, and what the user can do with it.

## The model in one paragraph

Every product in the gear catalog has a page that answers the questions a user asks before carrying or buying gear: how heavy is it, what is it made of, what does it cost and who sells it, what do owners say about it, and what else is like it. The page also knows the user's own relationship to the product. It shows whether they already own it, which packs carry it and whether it is on their Shopping List, and from it they can add it to a pack, to their Gear Inventory or to their Shopping List.

## What the page shows

From top to bottom:

1. **Photos**: a swipeable gallery. Tapping a photo opens it full screen, with pinch to zoom.
2. **Name, brand and model**, with the rating and number of reviews.
3. **Key facts**: weight in the user's units, price and category. Stock status is not shown: it comes from a scrape and goes stale.
4. **Yours**: shown only when it applies, for example "In your gear · In 2 packs" or "On your Shopping List". Each part opens what it refers to.
5. **Where to buy**: each retailer as a row with a storefront icon, its name, the price under it and an external-link arrow; tapping the row opens the product page in the browser. No stock status and no separate Visit Site button.
6. **Description**.
7. **Specifications**: a table of every spec the catalog has, such as materials, dimensions, capacity and temperature rating.
8. **Variants**: other sizes or colours of the same product, each opening its own page.
9. **Reviews** and **Questions & answers**: a few shown, with the rest a tap away.
10. **Used in N packs**, when other PackRat users carry it.
11. **Similar gear**: a row of comparable products, each opening its own page.

Sections with nothing to show do not appear.

## Actions

- **Add to Pack**: the primary action. It opens the pack picker and details step.
- **Add to Gear Inventory**: adds it to the items the user owns. If they already own it, this reads **In Your Gear** and opens their item.
- **Add to Shopping List**: puts it on the list to buy. If it is already there, this reads **On Shopping List** and opens it.
- **Share**: shares a link to the product page.

## On each platform

- **iPhone and iPad**: **Add to Pack** is a prominent button at the bottom of the screen. Shopping List and Share are in the top bar, and Gear Inventory is in the bottom bar beside Add to Pack.
- **Mac**: the product opens in the detail column beside the catalog list. The actions are toolbar buttons and also appear in the menu bar and the right-click menu of a catalog row, with keyboard shortcuts.
- **Android**: **Add to Pack** is an extended floating action button. Shopping List and Share are in the top app bar, and Gear Inventory is in its overflow menu.

## What this feature does not do

- It does not sell products or compare prices over time.
- It does not let users write reviews or edit catalog data.
- It does not compare several products side by side.
