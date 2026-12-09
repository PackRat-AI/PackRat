# Profile

Shows who the hiker is in PackRat and lets them manage their account.

## The model in one paragraph

The profile is the hiker's account at a glance. It opens on their photo, name and email with a count of their packs, trips and shared packs, then holds the few things that belong to the account itself: their name, their email, when they joined, and the ways out (signing out or deleting the account). Everything about how the app behaves lives in Settings, one tap away from the top of the profile. A hiker without an account sees what an account gives them and a way to create one.

## Header

The profile opens on the hiker's photo, or their initials on a tinted circle, with a camera badge for changing it from the camera or photo library. A photo over 5 MB is refused with a message saying it is too large. Below sit the hiker's name and email, then three counts side by side: packs, trips and shared packs. Packs and shared packs open their lists; trips opens trip stats when trip stats is available, and the trips list otherwise.

When the hiker's sign-in has expired, a card under the header asks them to sign in again to keep their changes in step across devices.

## Account

A list of rows with leading icons:

- **Name** opens a screen for first and last name, saved with a single Save button; the profile confirms the change.
- **Email** shows the account email.
- **Member since** shows the month and year the account was made.

## Signing out and deleting the account

Sign out sits below the account rows as an outlined button. If changes are still being saved to the hiker's account, the confirmation says so and offers to wait; otherwise it is a plain confirmation.

Delete account sits last, in the error colour. It asks for confirmation, states that packs, trips and shared packs the hiker owns are deleted and cannot be recovered, and signs them out once done.

## Without an account

A hiker who has not signed in sees a guest card explaining that their packs and trips stay on this device, and a Create account button above a short list of what an account adds: keeping packs across devices, shared packs, the community feed and cloud AI.

Trip stats has no row on the profile, for guests or account holders. Guests reach it from the Trips app bar and the stats line on Home.

## What the user controls

- Their photo and name.
- Signing out and deleting their account.

## What this feature does not do

- No username or public profile page.
- No changing the account email from the app.
- No account type or plan label on the profile; the plan lives in Settings.
- No notification switches on the profile; they live in Settings.
