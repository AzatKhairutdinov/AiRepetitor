# A learner enters by a signed link, with a login

A learner gets in with a link that the Tutor copies. No letter is sent, and a learner needs no e-mail.

**Link.** The link holds the membership, its end and a signature, made with `BETTER_AUTH_SECRET`. The database keeps only the end. So a new link cancels the old one, a use clears the end, and no secret lies in the database. A link lets one person in: the server takes it before it does anything else.

**Entry that stops halfway.** When a step of the entry fails, the link works again. Each later entry by a link also gives the earlier lessons again. A repeat changes nothing, so it finishes the entry.

**Login.** The Better Auth `username` plugin signs in by login. Better Auth needs an e-mail for each account, so the server makes one in the domain `login.invalid`. The app never shows it. «Вход» reads a text with «@» as an e-mail, and each other text as a login.

**New password.** A link sets a new password only for an account with no e-mail and no notebook outside the classes of this Tutor. So a link never opens a notebook outside those classes. The server checks this again when the link is used, and ends all sessions of the account. The Tutor sees the same button in each case. A learner reads on «Мои данные» who gives them a new password.

**E-mail later.** An account with the internal address can set an e-mail with `change-email`, with no letter to confirm it. No other account can change its e-mail. For a taken e-mail, Better Auth answers as if it had saved it, and changes nothing.

**Place.** The link and the entry are in the `tutor` scope. In `auth` they would make a cycle: `tutor` and `profiles` use `auth`.
