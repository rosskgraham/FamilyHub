# Alexa through a private custom skill on the backend

The Household's Echos are all on one Amazon account, and saying "Alexa, add milk" should put milk on the Hub's Shopping list (Feature #160). Amazon ended skills' access to Alexa's own shopping and to-do lists on 1 July 2024, so the Hub can't read or sync Alexa's list: the only way in is a custom skill with its own invocation name. So it's a private custom skill, "Family Hub" ("Alexa, ask Family Hub to add milk", Ross's choice, 6 December 2026), whose endpoint is `POST /alexa` on the backend (ADR 0010, ADR 0011).

- **Left in the development stage, never published.** A skill in development works on every device signed in to the developer's Amazon account, which is the Household's, and needs no certification. Ross makes the free developer account and the skill by hand (#162); the interaction model is in the repo, `backend/alexa/interaction-model.en-GB.json`.
- **No account linking.** The skill acts for the whole Household, as the wall does, and every add is sent by `alexa`. Who spoke isn't known or needed. Linking would mean an OAuth flow through the sign-in tenant for an account only the Household uses.
- **On the backend, not Lambda.** Amazon offers to host a skill on AWS Lambda, but that's another cloud account, another deploy and another secret to reach the backend. The backend already has the Shopping list's operations, merge rules and live updates; going through them means the wall and phones update live and nothing is added twice. It costs nothing more: Flex Consumption's free grant (ADR 0011) covers a few requests a day.
- **Anonymous at the Functions host, checked as Amazon requires.** An HTTPS endpoint for a skill must check every request came from Alexa ("Host a custom skill as a web service"): the signing certificate chain URL (https, `s3.amazonaws.com`, a path under `/echo.api/`, port 443), the certificate (in date, for `echo-api.amazon.com`, chaining to a trusted root), the `Signature-256` header over the raw body, and the timestamp within 150 seconds. Any failure is a 400. Then the request must be for the Household's skill, `ALEXA_SKILL_ID`, or it's a 403. The skill ID isn't a secret: it's in every request, and the signature, not the ID, is what proves Alexa sent it. So it's a Bicep parameter from a pipeline variable, not a Key Vault secret. The checks use `cryptography`'s certificate verifier and certifi's roots, both already in the backend's dependencies.
- **Nothing personal in the logs.** A refused request logs only which check failed; a failed add logs only the error's type. Never the body, the item or the Alexa user id.

## Considered Options

- **Alexa's own shopping list, synced:** what the Household already uses, but skills lost access to it on 1 July 2024.
- **AWS Lambda:** Amazon's default, with its checks done for it, but another cloud account and deploy, and the add still has to reach the backend.
- **The Alexa Skills Kit SDK for Python:** does the checks, but brings boto and a framework for one route and a handful of intents; the checks are short with `cryptography`.
- **Account linking through the sign-in tenant:** would say who added what, but the skill is the Household's, on one Amazon account, and the wall doesn't say who added either.
- **A published skill:** findable by anyone, and needs certification, for something only the Household should use.
