# Home and pack insights

Home tells a user what is next and gets them back into it in one tap; each pack explains where its weight comes from.

## The model in one paragraph

Home is a starting point, not a report. It greets the user, shows the one thing that matters most right now (the next trip and how ready its pack is), offers the packs they were last working on, and lists every part of the app in three plain groups: Plan, Organize and Explore. Detailed numbers live with the thing they describe. A pack's weight breakdown sits inside that pack, and upcoming and past trips sit inside Trips. Nothing on Home is a dead end: every card and row opens the screen that owns it.

## Greeting

The top of Home greets the user by first name with the time of day ("Good morning, Sam") above a short line, "Here's your outdoor dashboard." Their avatar sits beside it and opens their profile.

## Up next

A single card below the greeting answers "what's next?"

- **When a trip is coming up**, the card shows the trip name, its dates and a countdown ("In 6 days", "Tomorrow", "Today"). If the trip has a pack, it shows the pack's name, its base weight and a progress bar for how much is packed ("18 of 24 packed"). The forecast for the trip's location appears when one is available. The main button reads "Finish packing" while items remain and "Open pack" once everything is packed. A second button opens the trip.
- **When a trip is coming up but has no pack**, the card offers "Choose a pack" to attach one.
- **When nothing is planned but packs exist**, the card invites the user to plan a trip.
- **When the user has no packs**, the card invites them to start their first pack and opens the new pack form directly.

Under the card, three counts show Packs, Trips and Items. Each opens its list.

## Continue

A row of up to five compact cards shows the packs the user edited most recently. Each card shows the pack name, its total weight and when it was last edited ("Edited 2h ago"). A pack attached to the next trip always comes first. "See all" opens the Packs list sorted by last edited. The row is hidden for a user with no packs.

## Plan, Organize, Explore

The rest of Home is three titled groups of rows. Each row has a coloured icon, a name, a one-line status and a chevron.

- **Plan:** My Packs (pack count), Weather (an unread dot when an alert has arrived), Trips (upcoming count), AI Assistant.
- **Organize:** AI Packs, Gear Inventory (item count), Season Suggestions, Pack Templates (template count).
- **Explore:** Guides, Catalog, Community Feed, Trail Conditions, Shopping List, Wildlife ID.

A row appears only for a feature that is open to the user. Searching Home filters these rows by name and description, and shows a no-results message when nothing matches.

## Pack weight analysis

Every pack has a Weight Analysis screen, opened from the weight summary on the pack's own screen.

- **Base weight first.** Base weight is the headline number, with its class beside it: Super ultralight (under 5 lb), Ultralight (under 10 lb), Lightweight (under 20 lb) or Traditional. Tapping the class explains the thresholds. Worn, consumable and total weight sit in a row beneath, each with its share of the total.
- **Weight by category.** A donut shows how the base weight splits across categories, with the largest five named and the rest grouped as Other. Below it, a list gives every category its colour, weight and percentage. Tapping a slice or a row opens that category's items, heaviest first, with each item's share of the category.
- **Heaviest items.** The five heaviest items in the pack, each with its weight and share of base weight. Tapping one opens the item.
- **Toggle what counts.** A switch includes or excludes worn and consumable items from the breakdown, so the user can see base gear alone or everything they carry.
- **Empty pack.** A pack with no items shows a short message and a button to add items, not empty charts.

All weights use the user's chosen unit.

## Trips: upcoming and past

The Trips list opens on Upcoming, with segmented buttons for Upcoming and Past. Upcoming trips run soonest first and show their countdown; past trips run most recent first. A trip in progress stays in Upcoming, marked "Underway", until its end date passes.

## What the user controls

- Which pack a trip uses, which decides the pack in Up next.
- The packed state of each item, which drives the progress bar.
- Worn and consumable on each item, and whether those count in the breakdown.
- The weight unit used everywhere.

## What this feature does not do

- No separate Current Pack, Recent Packs, Pack Stats or Pack Categories screens. Their jobs are covered by Up next, Continue, and Pack weight analysis.
- No pack weight history chart. A pack changes in discrete edits, so a line over time shows noise rather than progress.
- No customisable or reorderable Home layout.
- No cross-pack statistics or totals on Home beyond the three counts. Lifetime numbers belong to Trip stats.
