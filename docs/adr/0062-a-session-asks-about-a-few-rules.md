# A session with words asks about a few rules

A card of the start screen now says how many different words and rules a session holds: about 15 words and 1–2 rules in 10 minutes, about 45 words and 3–5 rules in 30 ([task](https://127.0.0.1:19173/tasks/5cef1def-103a-4789-8de6-6a2585160914)). A session could ask about many rules, one task each, so the card could not say it.

While a session has words, it asks about at most 2 different rules in 10 minutes and 5 in 30. When it reaches that number, each later rule task is about one of those rules. When they reach their limit of asks ([ADR 0060](0060-a-session-takes-each-word-once.md)), the rest of the rule time goes to words. A session with no words asks about all rules, and an open 60-minute session has no limit on the number of rules.

The session keeps the asked rules in the stored task (`workout.task`), as it keeps the used words. Tasks are prepared only for the rules that the session can ask about.

**Considered options:**

- To raise the limit of asks of one rule, so that the rule time stays full. Rejected: the same rule would come again and again.

**Consequences:**

- This changes the share of about 60% words and 40% rules (request e36c8009): a session whose rules reach their limits gives more words and fewer rule tasks.
- The first number of the range on a card is what the Learner usually gets. A Learner with one rule gets one.
