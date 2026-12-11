# Season suggestions

Turns "where am I going" into ready-made packs suited to the time of year, so a user can start from a sensible kit instead of a blank list.

## The model in one paragraph

A user names a destination and gets back a short set of suggested packs, each shaped by the season at that place right now. Season Suggestions is a normal screen in the app's navigation, not a pop-up: it opens from Home, and back always returns to where the user came from. The results read like a gallery. Each suggestion is one row with its name, what it is for and how many items it holds; tapping it opens that suggestion on its own screen, where the user sees every item and decides whether to make it a pack. Creating a pack is one tap from that screen, and the new pack is a normal pack the user owns and can edit like any other.

## Choosing a destination

The screen opens on a single question: where are you going. Tapping it opens a full-screen search, the way a maps app picks a place. The first row is always the user's current location; below it, matching parks, trails, cities and regions appear as the user types, each with its name and the region it sits in. Choosing either one asks for suggestions straight away.

Using the current location asks for location permission the first time. If permission is refused, the app says so and offers a way to the phone's settings; if the location cannot be found, it says so and the user stays in the search to type a place instead. While suggestions load, the screen says so; if the request fails, the error appears with a way to try again.

## The suggestions list

Results open with a short summary of what the suggestions are based on: the season and the place as understood. Below it, one row per suggested pack shows its name, its category, a one-line description and its item count, with a chevron that says tapping goes somewhere. Items are never listed inline and rows never expand in place. A suggestion the user has already turned into a pack is marked as created.

A new search starts from the destination field again, without leaving the screen.

## A suggestion up close

Tapping a suggestion opens its own screen. It shows the suggestion's name, description and category, then every item it contains with its weight and whether it is worn, and the total weight of the kit. The primary action, Create Pack, sits where the user's thumb expects it and stays visible while they scroll.

Creating the pack confirms it and changes the action to View Pack, which opens the new pack. Coming back to the same suggestion later in the session still shows View Pack, so the user never creates a duplicate by accident.

## Who can use it

Season Suggestions needs an account. A guest who opens it sees what it does and an invitation to sign in, and building packs by hand keeps working without one.

## User controls

- The destination, typed or taken from their current location, and starting a new search at any time.
- Which suggestions to open, and which to turn into packs.
- Everything about a created pack afterwards, since it is an ordinary pack.

## What this feature does not do

- It does not let a user edit a suggestion before creating it; editing happens on the created pack.
- It does not save past searches or suggestions between sessions.
- It does not pick a destination from the user's trips.
- It does not let a user choose a different season or date than the current one.
