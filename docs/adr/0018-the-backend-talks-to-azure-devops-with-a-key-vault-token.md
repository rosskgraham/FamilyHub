# The backend talks to Azure DevOps with a token from the Key Vault

The Household's ideas and bug reports from the wall go on the private Azure DevOps board as cards in Idea, tagged `from-kids` (#115). The Hub doesn't talk to Azure DevOps itself: it sends them to the backend (ADR 0010), which it already signs in to as itself with its certificate, and the backend creates and reads the cards with a personal access token. The token has Work Items (Read & write) only, for the `rossgraham` organisation only. It's a Key Vault secret, `devops-ideas-token`, which the function app reads through a Key Vault reference app setting, with Key Vault Secrets User on that one secret, as it reads its client secret (ADR 0016). The token itself is made by hand ([the ideas runbook](../runbooks/ideas-setup.md)); everything else is Bicep through the pipeline (ADR 0008).

- **The Pi gets no new credential.** The Pi sits on the wall, in the house, where anyone can reach it. A token there would be one more secret to copy, renew and lose, and anything on the Pi could use it on the whole board. The backend already holds secrets, in the Key Vault, and the Hub already signs in to it.
- **The backend limits what the token can do.** It only ever creates cards in Idea, and only ever changes or reads cards tagged `from-kids`, whatever the Hub asks. Only the Hub's app role can call it; a Member's token gets a 403.
- **Who sent an idea goes on the card, never in the repo.** The board is private; the repo is public. Ways of working and the skills say a card's sender is never copied into a commit, PR, branch name or anything else in the repo.
- **The token runs out.** Azure DevOps tokens last a year at most, so it's renewed by hand, as the runbook says. Until it's renewed the endpoints say 503 and the log says why.

## Considered Options

- **A token on the Pi, with the Hub calling Azure DevOps itself:** simplest, but a new secret on the device in the house, with nothing between it and the board.
- **The function app's managed identity in Azure DevOps:** no token to renew, but the organisation would have to be connected to the Entra tenant the identity is in, and the identity added as a user with a licence, a bigger change to how the board is run than this needs.
- **The token as a plain app setting, or in the pipeline's variable group:** no Key Vault reference to set up, but the token would be readable as text by anyone who can see the function app's settings or the pipeline.
