# Location in chat

Lets a user tell the assistant where they are headed, from inside the conversation, so its advice fits the place and its weather.

## The model in one paragraph

A chip at the top of the chat shows the place the assistant is planning around. When no place is set, the chip invites the user to add one, and tapping it opens a place search over the chat: type to search for a place, use where you are now, or pick one of your saved weather locations. Choosing one sets it and returns the user to their conversation with nothing lost. The user never leaves the chat to set a location, and the location set here belongs to the chat; it does not change the weather screen's list.

## Where the location comes from

When a chat opens, it starts with the user's active weather location if they have one. Otherwise it starts with no location and the chip reads "Add location".

## Adding or changing the location

Tapping the chip opens a full-screen place search over the chat, with three ways to pick a place:

- **Search**: typing a name lists matching places. Picking a result sets it.
- **Use current location** asks for location permission the first time, then sets the user's current town or region. If permission is refused, the user is told how to allow it in settings and stays in the chat.
- **Saved locations** lists the places already saved in weather, for a one-tap pick, while nothing has been typed. The section is hidden when there are none.

The search is the same one used to pick a place for season suggestions, so it looks and behaves the same in both places.

## What the chip shows

Once a place is set, the chip shows its name, and the current temperature when it is known. Tapping it reopens the same search, and the close icon on the chip removes the location.

## How the assistant uses it

The assistant treats the chosen place as where the user is planning for. It factors in that place's conditions when recommending gear or plans, and a weather question with no place named is answered for it. Changing the place applies from the next message on; earlier answers stay as they were.

## User controls

- Add a location from search, current position or saved weather locations.
- Change or remove the location at any time without leaving the chat.

## What this feature does not do

- It does not send the user to the weather screen to set a location.
- It does not save a place picked in chat to the weather list.
- It does not track the user's position continuously; current location is read once, when chosen.
- It does not keep a separate location per conversation.
