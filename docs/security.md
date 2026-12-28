# Security

## Encryption

```
Your password    -> Argon2id -> key 1: opens your master key, stays in the browser
                             -> key 2: proves your login to the server
Master key       -> opens the key of each vault
Vault key        -> encrypts the entries and the file keys
Access key       -> Argon2id -> opens a copy of the vault key for one recipient and one vault
```

Entries and files use XChaCha20-Poly1305 with 256-bit keys. The browser does all of this work.

Each file has its own key. The browser encrypts the file in parts, and finds a part that is changed, missing or in the wrong position. The name and type of a file are encrypted too, but the server can see its size.

Each access key has its own random salt. The server never receives an access key. It stores only the encrypted copy of the vault key.

The server never receives your password. It gets only key 2, and stores a hash of it. Nobody can calculate key 1 from key 2.

But a weak password is still a risk: a person who controls the server can try many passwords against the stored data. Use a long password. Also, the server sends the app to your browser, so a person who controls the server can send a changed app. Host the app on a server that you trust.

## What the server stores

| Encrypted | Not encrypted |
|---|---|
| Contents of entries | Names and email addresses |
| Files | Vault names and descriptions, entry titles |
| All vault keys | Hints for recipients |
| | Photos of contacts |
| | Audit log with IP addresses |

The server itself must read three more secrets: the two-factor secrets, and the SMTP and S3 passwords from the admin panel. They are encrypted in the database with a key from `DO_ENCRYPTION_PEPPER`. So a stolen copy of the database is not enough to use them, but a person who controls the server can read them.

Dear Ones has no tracking and sends no data to its developers.

## Login protection

- After 10 wrong passwords from one address, the server refuses more tries for this account from this address for 15 minutes. You can still log in from a different address, so a stranger cannot lock you out.
- After 10 wrong two-factor codes, the server refuses more codes for this account for 15 minutes. Only a person who knows the password can cause this.
- Each two-factor code works only once.
- You must enter your password again to change your password or email, to add a passkey, to replace your recovery key and to delete your account.

## Timer and delivery

- A check-in link in an email opens a page with a button. The link alone does nothing, because some mail programs open all links.
- You can ask a recipient to confirm their email address. The link works once and for 30 days, and gives no access to a vault. The answer is only a sign for you: the delivery does not wait for it.
- If the server was off when your time ended, you get a new period. The same is true for the time to stop a delivery.
- If the server cannot send the email to a recipient, it tries again: every 5 minutes on the first day, and then each hour.
- If you revoke a delivery, all links stop working and all tiers are locked again.
- If the admin disables an account, its timer stands still and its vaults are not delivered. The timer starts again from zero when the admin enables the account.

## Good practice

- Use HTTPS, and enable two-factor login.
- Use the access key that the app suggests: six random words. If you write your own key, do not use a known sentence, a song or a name. The app refuses many weak keys, but it cannot find all of them.
- The access key is not case-sensitive: `River Stone` and `river stone` are the same key. Extra spaces do not matter, but the spaces between the words are necessary. This helps a recipient who types the key from paper. For a stronger key, add more words, not capital letters.
- Write the access key on paper before you save it. The app cannot show it again. If you lose it, set a new key and give it to the recipient.
- Give the access key in person or on paper. Do not send it by email.
- Do not write the access key in the hint. The hint is not encrypted, and everybody with the private link can read it.
- Save your recovery key offline. If you forget your password, it is the only way to open your vaults. A password reset by email does not open them.
- Back up `.env` and the database separately.

## Known limits

These points are not solved yet:

- If you change an access key or remove a recipient, the key of the vault itself stays the same. A person who already copied the old data can still read that copy.
- After you log out all devices or change your password, another device can still work for 15 minutes at most.
- There is no limit for the total size of the files of one account. Give accounts only to people that you trust.
- A new user can use the app before the email address is confirmed. The next login needs the confirmation.
- The limits for wrong passwords are in memory. A restart of the server clears them.

## Report a problem

Do not put a security problem in a public issue. Use a private security advisory on GitHub.
