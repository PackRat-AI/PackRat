# AI chat

A conversation with PackRat's assistant about gear, packs, trips and conditions, which can look things up and act on the hiker's packs.

## The model in one paragraph

The assistant is opened from three places, and where it is opened sets what it knows: from the app it answers general questions, from a pack it knows that pack's items and weights, and from an item it knows that item. The screen greets the hiker in that context and offers suggestions to start from. Answers stream in as they are written, and when the assistant looks something up (weather, the gear catalog, a pack, a guide, the web) the result appears as a card in the conversation rather than as text. Each context keeps its own conversation, so reopening a pack's chat picks up where it left off.

## Starting a conversation

An empty chat shows a greeting matched to the context and a row of suggestion chips. From the app: Ultralight tips, Gear for a 3-day hike, Rain prep, Essential first aid, Food planning. From a pack: What's missing?, Cut weight, Heaviest items, Redundant gear, Rain ready. From an item: questions about that item. Tapping a chip sends it.

An Add location chip sets where the hiker is headed, so weather answers are for that place.

## Answers and cards

Answers appear as they are written. While one is coming in, Send turns into Stop. Lookups show a short status line while they run, then a card: a forecast for weather, product cards for catalog results with a way to add one to a pack, a pack summary, an item, a guide, or web results with their sources. Changes the assistant makes to a pack, such as adding an item, show what changed.

## Cloud or on-device

The title opens a sheet to choose where answers come from: PackRat's cloud assistant, which needs an account, or the on-device model, which works offline and without an account. Until the on-device model is downloaded, choosing it shows a card to download it.

## Managing the conversation

Each context keeps its conversation between visits. Clear in the top bar starts it over after a confirmation. Long-pressing a message offers Copy and Report. Report asks for a reason and optional details and sends them for review.

## When something goes wrong

A failed answer shows in the conversation with Retry. When a conversation grows too long to continue, the chat says so and offers Clear chat.

## Without an account

A hiker who has not signed in can use the on-device model. Choosing the cloud assistant asks them to sign in.

## What the user controls

- Which assistant answers, cloud or on-device.
- The location used for weather.
- Clearing a conversation, copying and reporting messages.

## What this feature does not do

- No voice input in the chat.
- No list of past conversations; each context keeps one.
- No photo or file attachments.
- No sharing a conversation.
