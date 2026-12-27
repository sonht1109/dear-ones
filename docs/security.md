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

Dear Ones has no tracking and sends no data to its developers.

## Good practice

- Use HTTPS, and enable two-factor login.
- Use the access key that the app suggests: six random words. If you write your own key, do not use a known sentence, a song or a name. The app refuses many weak keys, but it cannot find all of them.
- Write the access key on paper before you save it. The app cannot show it again. If you lose it, set a new key and give it to the recipient.
- Give the access key in person or on paper. Do not send it by email.
- Do not write the access key in the hint. The hint is not encrypted, and everybody with the private link can read it.
- Save your recovery key offline. If you forget your password, it is the only way to open your vaults. A password reset by email does not open them.
- Back up `.env` and the database separately.

## Known limits

These points are not solved yet:

- If you change an access key or remove a recipient, the key of the vault itself stays the same. A person who already copied the old data can still read that copy.
- The SMTP and S3 passwords from the admin panel, and the two-factor secrets, are not encrypted in the database.
- After you log out all devices or change your password, another device can still work for 15 minutes at most.
- A client can send a false IP address to get around the rate limits.
- **Delete account does not work.** The app shows no error, but the data stays.
- There is no limit for the total size of the files of one account. Give accounts only to people that you trust.

## Report a problem

Do not put a security problem in a public issue. Use a private security advisory on GitHub.
