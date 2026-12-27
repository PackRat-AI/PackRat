# Email verification

Confirms that a hiker who signs up with an email and password owns that address before their account is active.

## The model in one paragraph

Signing up with an email and password ends on a verification step. PackRat sends a six-digit code to the address, and the hiker types it in to finish creating their account. Until they do, they are not signed in, and their packs and trips stay on the device as they would for a guest. Signing in with Apple or Google skips this step, because those accounts arrive already verified.

## Sign-up

The hiker fills in their name, email and password as before and taps Create account. Instead of landing signed in, they move to a screen titled Check your email that shows the address the code went to and six digit boxes. The keyboard opens on the first box, and the code from the email fills in automatically where the system offers it. Entering the sixth digit submits the code; there is no separate button to tap.

A correct code signs the hiker in and takes them where sign-up would have taken them. A wrong code shakes the boxes, clears them and says the code did not match. An expired code says so and offers a new one.

## The email

The email comes from PackRat, carries the code in large type near the top and says how long it lasts. A code is good for 15 minutes, and only the most recent code works.

## Resending and changing the address

Under the code boxes, Resend code is available once 30 seconds have passed since the last email, with a countdown until then. Sending a new code replaces the old one.

Wrong email? goes back to the sign-up form with everything still filled in, so the hiker can fix the address and send a new code.

## Coming back later

A hiker who leaves before entering the code can come back to it. Signing in with that email and password returns them to the Check your email screen and sends a fresh code, rather than refusing the sign-in.

## What the user controls

- Resending the code.
- Going back to correct the email address.

## What this feature does not do

- No verification for accounts created with Apple or Google.
- No verification link; the email carries a code only.
- No re-verification for accounts that existed before this feature.
- No changing the account email from the app, and so no verification of a changed address.
- No limited, unverified mode; an account is either verified or not signed in.
