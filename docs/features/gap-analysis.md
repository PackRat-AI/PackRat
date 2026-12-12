# Gap analysis

Finds the gear a pack is missing for a specific trip and lets the user add the right items in one pass.

## The model in one paragraph

A user opens gap analysis from a pack. One screen holds the whole job: the trip it is for at the top, already filled in from what the app knows, and a single action to check the pack against it. The results read like a shopping list someone knowledgeable wrote for you: a one-line verdict, then the missing gear grouped by how much it matters, each suggestion paired with a real item from the gear catalog. The essentials arrive already ticked, everything else is one tap away, and a single button adds the selection to the pack. The user never walks through a chain of pickers to get an answer, and never leaves the screen to change the question.

## Describing the trip

The trip context sits at the top of the screen as a row of chips, so it is visible and editable at every moment rather than asked for up front.

- **Activity** starts as the pack's own category. Tapping it offers the full list of activities.
- **Location** starts empty. Tapping it opens a place search with the user's current location at the top, the same search used everywhere else a place is picked. A location adds local weather to the analysis; it is never required, and the chip's ✕ removes it.
- **Trip length** starts at an overnight. Tapping it offers day trip, overnight, a few nights or a week or more.

Changing any chip after results are showing runs the analysis again for the new trip.

## Running the analysis

The primary button checks the pack against the trip. While it works, the screen shows the shape of the results it is about to fill, with a short line saying what it is doing, rather than a bare spinner. A pack with no items cannot be analysed; the button is replaced by a prompt to add gear first.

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

Essential items start ticked; Recommended and Optional start unticked. Tapping a row's checkbox toggles it.

Tapping the rest of a row opens a sheet of other catalog matches for that gap, best match first, with photo, brand, weight and price where known. Picking one replaces the row's item and ticks it.

## Adding to the pack

A button pinned to the bottom of the screen names exactly what it will do, such as "Add 3 items", and is disabled when nothing is ticked. Tapping it adds every ticked item to the pack in one go with its worn and consumable markings, closes gap analysis and returns to the pack, where a confirmation names how many items were added and offers to undo the whole addition.

## When something goes wrong

If the analysis cannot be completed, the screen says so in a full sentence and offers to try again, keeping the trip the user described. If adding items fails, nothing is half-added silently: the screen stays open with the selection intact and says which items could not be added.

## User controls

- Edit activity, location and trip length at any time; results refresh for the new trip.
- Tick or untick any suggestion.
- Swap any suggestion's catalog item for another match.
- Add the selection in one action, or close without changing the pack.
- Undo an addition from the confirmation.

## What this feature does not do

- It does not walk the user through separate activity and location pickers before showing anything.
- It does not set quantities; every added item is added once and can be adjusted in the pack.
- It does not add gear that has no catalog match as a free-text item.
- It does not save past analyses or compare them over time.
- It does not shop or link out to retailers from the results.
