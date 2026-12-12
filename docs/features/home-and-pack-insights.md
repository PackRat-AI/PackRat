# Home and pack insights

Home is a clean starting point into every part of the app; each pack explains where its weight comes from.

## The model in one paragraph

Home is a starting point, not a report. It greets the user and lists every part of the app in three plain groups: Plan, Organize and Explore. Each row carries a one-line status, so counts like packs, upcoming trips and gear items are visible without a separate summary. Detailed numbers live with the thing they describe. A pack's weight breakdown sits inside that pack, and upcoming and past trips sit inside Trips. Nothing on Home is a dead end: every row opens the screen that owns it.

## Greeting

The top of Home greets the user by first name with the time of day ("Good morning, Sam"). Their avatar sits beside it and opens their profile.

Beneath the greeting, a stats line counts this year's trips and distance ("4 trips this year · 61 mi"), or every trip so far before the year has one. Tapping it opens Trip Stats. Before any trip has finished, or when Trip Stats is not open to the user, the line reads "Here's your outdoor dashboard." instead. This line is the one way into Trip Stats from Home; it is not a card or a summary block.

## Plan, Organize, Explore

The rest of Home is three titled groups of rows. Each row has a coloured icon, a name, a one-line status and a chevron.

- **Plan:** Trips (upcoming count), Weather (current conditions, with an unread dot when an alert has arrived), Trail Conditions, Season Suggestions, Offline Maps, PackRat AI.
- **Organize:** My Packs (pack count), Shared Packs, Pack Templates, Gear Inventory (item count), Shopping List.
- **Explore:** Guides, Catalog, Community Feed, Wildlife ID.

A row appears only for a feature that is open to the user. Searching Home filters these rows by name and description, and shows a no-results message when nothing matches.

## Packs list

The Packs list puts the most recently edited pack first. Adding, changing or removing an item counts as editing its pack, so the pack a user was just working on is always at the top.

## Pack weight analysis

Every pack has a Weight Analysis screen, opened from the weight summary on the pack's own screen.

- **Base weight first.** Base weight is the headline number, with its class beside it: Super ultralight (under 5 lb), Ultralight (under 10 lb), Lightweight (under 20 lb) or Traditional. Tapping the class explains the thresholds. Worn, consumable and total weight sit in a row beneath, each with its share of the total.
- **Weight by category.** A single bar shows how the weight splits across categories, with the largest five in their own colours and the rest grouped as Other in grey. Below it, a list gives every category its colour, weight and percentage. Tapping a segment or a row opens that category's items, heaviest first, with each item's share of the category.
- **Heaviest items.** The five heaviest items in the pack, each with its weight and share of base weight. Tapping one opens the item.
- **Toggle what counts.** A switch includes or excludes worn and consumable items from the breakdown, so the user can see base gear alone or everything they carry.
- **Empty pack.** A pack with no items shows a short message and a button to add items, not empty charts.

All weights use the user's chosen unit.

## Trips: upcoming and past

The Trips list opens on Upcoming, with segmented buttons for Upcoming and Past. Upcoming trips run soonest first and show a countdown ("In 6 days", "Tomorrow", "Today") and, when the trip has a pack, how much of it is packed ("18 of 24 packed"). Past trips run most recent first. A trip in progress stays in Upcoming, marked "Underway", until its end date passes.

The Trips app bar holds Trip Stats and Trail Conditions as icon buttons before New Trip, each shown only when the feature is open to the user. Both belong to trips as a whole rather than to Upcoming or Past, so they sit above the segments instead of inside either list, and Trip Stats has no row on Home (the greeting's stats line opens it). Trail Conditions also has a row in Home's Plan group.

## What the user controls

- The packed state of each item, which drives a trip's packed count.
- Worn and consumable on each item, and whether those count in the breakdown.
- The weight unit used everywhere.

## What this feature does not do

- No separate Current Pack, Recent Packs, Pack Stats or Pack Categories screens. Their jobs are covered by the Packs list ordered by last edited, the Upcoming trips list, and Pack weight analysis.
- No cards on Home: no summary block, no next-trip card and no recently edited row.
- No pack weight history chart. A pack changes in discrete edits, so a line over time shows noise rather than progress.
- No customisable or reorderable Home layout.
- No cross-pack statistics or totals on Home beyond the row statuses. Lifetime numbers belong to Trip stats.
