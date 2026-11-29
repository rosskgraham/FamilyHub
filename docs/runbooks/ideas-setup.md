# Let the backend put the Household's ideas on the board

The backend's `/ideas` endpoints (#115, [ADR 0018](../adr/0018-the-backend-talks-to-azure-devops-with-a-key-vault-token.md)) put ideas and bug reports from the wall on the private Azure DevOps board. They sign in to Azure DevOps with a personal access token kept in the Key Vault. The token is made by hand, as Azure DevOps has no API for it that Bicep can call. Everything else is Bicep, deployed by the pipeline.

## What it costs

Nothing new: the existing Key Vault and function app. The function app reads the secret when it starts, about 2p per 10,000 reads.

## 1. Make the token

In Azure DevOps, **User settings → Personal access tokens → New Token**:

- **Name:** `FamilyHub backend ideas`
- **Organization:** `rossgraham` only, not all accessible organisations
- **Expiration:** the longest Azure DevOps offers (a year at most). Note the date.
- **Scopes:** Custom defined, **Work Items: Read & write**, and nothing else

Copy the token: it's shown once. Cards the backend creates show as created by Ross, as the token is his.

## 2. Put it in the Key Vault

In Git Bash or WSL, signed in to Ross's usual directory, without it going into the shell's history:

```bash
read -rs token   # paste the token, then Enter; nothing shows
az keyvault secret set --vault-name kv-familyhub-<suffix> --name devops-ideas-token \
  --expires <the token's expiry, such as 2027-11-29T00:00:00Z> --value "$token" --output none
unset token
```

## 3. Turn it on in the pipeline

In Azure DevOps, **Pipelines → Library → familyhub**, add the variable `FAMILYHUB_IDEAS_TOKEN_READY` with the value `true` (not secret), and save. Then run the pipeline on main.

Only once the secret is there: the Bicep gives the function app Key Vault Secrets User on that one secret, and Azure can't give a role on a secret that doesn't exist, so the deploy would fail. Until the variable is `true`, `DEVOPS_TOKEN` is empty and the `/ideas` endpoints say 503, "Ideas aren't set up yet."

## 4. Check it

- In the portal, the function app's **Settings → Environment variables** shows `DEVOPS_TOKEN` as a Key Vault reference with a green tick. The value is never shown as text.
- Signed in as the Hub, `GET /ideas` answers `{"ideas": [...]}` rather than a 503.

## Renewing it

A month before it expires: make a new token the same way (or **Regenerate** the old one), set it in the Key Vault again (a new version, with its new expiry), and restart the function app so it reads it:

```bash
az functionapp restart --name func-familyhub-<suffix> --resource-group rg-familyhub
```

If it runs out first, the `/ideas` endpoints say 503, "Can't reach the board right now", and the function app's log says "Azure DevOps refused the token".
