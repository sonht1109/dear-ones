# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Owner:** a person who runs Dear Ones on their own server. They store passwords, accounts, letters and files for the people they love, and they check in from time to time.
- **Recipient:** a relative or friend who gets an email with a private link, often on a phone and possibly after a death. They have no account. They open the vault with an access key.
- **Trusted contact:** a person who gets a warning and can stop a false alarm.
- **Self-hoster:** a person who finds the project on GitHub and runs it for their own family.

The owner's own family and public self-hosters are equally important.

## Product Purpose

Dear Ones keeps a final message and important information safe, and delivers them to the chosen people if the owner stops checking in. Success means that the owner trusts it and checks in without effort, and that a recipient can open the vault without help.

## Positioning

A self-hosted vault that delivers itself: the browser encrypts the contents, a check-in timer controls delivery, and each recipient has a different access key for each vault.

## Operating Context

- The owner opens the app for a short time to check in, and sometimes for longer to add entries.
- The check-in interval is 1 to 365 days. Three reminders come before the switch starts, and an abort window comes after.
- The owner gives access keys to people outside the app, for example on paper.

## Capabilities and Constraints

- The dashboard must do one job best: show the switch state and the next deadline, and let the owner check in fast.
- Switch states: inactive, active, due soon, overdue, paused, triggered with an open abort window, delivery in progress, delivered.
- Light mode, dark mode and system mode must stay.
- English and Vietnamese must stay. Fonts must support Vietnamese.
- An admin can set a custom app name and accent color. The UI must work with them.
- The app must not load fonts or other assets from third-party servers.
- The AGPL-3.0 license requires the source link in the footer.
- Terms: vault, entry, beneficiary, trusted contact, access key, switch, check-in.

## Brand Commitments

- The name is Dear Ones. The tagline is "Your final message, safely delivered."
- The logo concept is an envelope closed with a heart. The concept stays. Its colors can change with the app colors.
- The app colors can change.
- The tone is calm and warm, because recipients can open the app after a death.

## Evidence on Hand

- Logo: `web/public/logo.svg` and `web/public/logo.png`
- UI text: `web/locales/en` and `web/locales/vi`
- There are no testimonials, user numbers or press quotes. Do not invent them.

## Product Principles

1. State first: the owner knows in one look if all is well.
2. Never alarm without a reason, and never hide a real alarm.
3. A person in grief can use the recipient pages without instructions.
4. Say what the server can and cannot see.
