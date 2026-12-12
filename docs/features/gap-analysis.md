# Gap analysis

Finds the gear a pack is missing for a specific trip and lets the user add the right items in one pass.

## The model in one paragraph

A user opens gap analysis from a pack and it works in two steps, the way trip-planning apps do. First comes the trip: activity, place and length on one short screen, already filled in from the pack, so the check is one tap away. Then come the results, which read like a shopping list someone knowledgeable wrote for you: a short verdict, then the missing gear grouped by how much it matters, each suggestion paired with a real item from the gear catalog. The essentials arrive already ticked, everything else is one tap away, and a single button adds the selection to the pack. The trip stays summarised at the top of the results, with Edit to go back and change it.

## Describing the trip

The trip screen asks three things, all answered in advance:

- **Activity** starts as the pack's own category and is picked from a set of chips.
- **Location** starts empty. Tapping it opens a place search with the user's current location at the top, the same search used everywhere else a place is picked. A place lets the check account for local weather; it is never required, and the ✕ in the field removes it.
- **Trip length** starts at one night and is picked from day, 1 night, 2–3 nights or 4+ nights.

A button at the bottom checks the pack against the trip. A pack with no items cannot be checked; the screen says so and suggests adding gear first.

## Running the analysis

While the check runs, the results screen shows the shape of the list it is about to fill, with a short line saying what it is doing, rather than a bare spinner. The trip is summarised in one line at the top, such as "Backpacking · Yosemite · 2–3 nights", with Edit beside it; Edit, or the back button, returns to the trip screen with everything as it was, and checking again replaces the results.

## Reading the results

Results open with a summary: a sentence or two on how ready the pack is for this trip.

The missing gear follows in three sections, in order: **Essential**, **Recommended** and **Optional**. Each suggestion is one row showing:

- the catalog item that best fills the gap, with its photo, name, brand and weight
- what the gap is and why it matters for this trip, in one line
- a marker when the item is worn or consumable, so the pack's weights stay right once it is added
- a checkbox

When the catalog has no good match for a suggestion, the row still explains the gap, without a checkbox.

When nothing is missing, the screen says the pack is ready for this trip and offers to close.

## Choosing the gear

Essential items start ticked; Recommended and Optional start unticked. Tapping anywhere on a row ticks or unticks it. A ticked row looks like any other row apart from its checkbox.

When the catalog has more than one match for a gap, the row has a **Choose another** button. It opens a sheet of the other matches, best first, with photo, brand, weight and price where known. Picking one replaces the row's item and ticks it.

## Adding to the pack

A button pinned to the bottom of the screen names exactly what it will do, such as "Add 3 items", and is disabled when nothing is ticked. Tapping it adds every ticked item to the pack in one go with its worn and consumable markings, closes gap analysis and returns to the pack, where a confirmation names how many items were added and offers to undo the whole addition.

## When something goes wrong

If the analysis cannot be completed, the screen says so in a full sentence and offers to try again, keeping the trip the user described. If adding items fails, nothing is half-added silently: the screen stays open with the selection intact and says which items could not be added.

## User controls

- Set activity, location and trip length before checking, and go back to change them after.
- Tick or untick any suggestion.
- Swap any suggestion's catalog item for another match.
- Add the selection in one action, or close without changing the pack.
- Undo an addition from the confirmation.

## What this feature does not do

- It does not ask for the trip one question at a time; all three answers sit on one screen.
- It does not set quantities; every added item is added once and can be adjusted in the pack.
- It does not add gear that has no catalog match as a free-text item.
- It does not save past analyses or compare them over time.
- It does not shop or link out to retailers from the results.
