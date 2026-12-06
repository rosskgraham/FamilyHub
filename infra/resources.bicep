// FamilyHub's Azure resources: a Key Vault for the setup scripts' secrets, Log Analytics with Application
// Insights for the Hub's telemetry (ADR 0005), and the family app's backend (backend.bicep, ADR 0011).
// Everything is on a free tier or inside a free allowance, apart from Key Vault, which has no free tier and was
// approved at a few pence a year, and the backend's storage account, approved at pennies a month.
// main.bicep deploys this into rg-familyhub, which it creates.

targetScope = 'resourceGroup'

@description('Where the resources live.')
param location string = resourceGroup().location

@description('The Entra object ID of the person who runs the setup scripts. They can read and write the secrets.')
param adminObjectId string

@description('The most the Log Analytics workspace takes in a day, in GB. 0.15 a day stays inside the 5 GB a month that is free; past it, data is dropped rather than charged. A string, because Bicep has no decimals.')
param dailyCapGb string = '0.15'

@description('How long telemetry is kept. Up to 31 days is free.')
@minValue(30)
@maxValue(31)
param retentionDays int = 30

@description('The ID of the FamilyHub External ID tenant, which signs in Members and the Hub (the sign-in runbook). Empty until that is set up, and while it is empty the API refuses anything that needs sign-in.')
param entraTenantId string = ''

@description('The subdomain of the External ID tenant, as in <subdomain>.ciamlogin.com.')
param entraSubdomain string = ''

@description('The client ID of the FamilyHub API app registration: the audience its access tokens are for.')
param apiClientId string = ''

@description('The client ID of the FamilyHub app registration, which the backend signs Members in as, a confidential client (ADR 0016). Its secret is family-app-client-secret in the Key Vault (the sign-in runbook).')
param appClientId string = ''

@description('Whether devops-ideas-token, the Azure DevOps personal access token for the Household\'s ideas (ADR 0018), is in the Key Vault yet (the ideas runbook).')
param ideasTokenReady bool = false

@description('The ID of the private "Family Hub" Alexa skill (amzn1.ask.skill...) from the Alexa developer console (ADR 0020). Not a secret. The API answers only that skill, and while it is empty, /alexa says 503.')
param alexaSkillId string = ''

// Key Vault, function app and storage account names are global, so a short suffix from the resource group
// keeps them unique.
var suffix = take(uniqueString(resourceGroup().id), 6)
var tags = {
  project: 'familyhub'
}

// Built-in role: read and write secrets, nothing else.
var keyVaultSecretsOfficer = 'b86a8fe4-44ce-4948-aee5-eccb2c155cd7'
// Built-in role: manage certificates (create, read, renew, delete), nothing else. For the Hub's sign-in certificate.
var keyVaultCertificatesOfficer = 'a4417e6f-fecd-4de8-b567-7b0420556985'

resource vault 'Microsoft.KeyVault/vaults@2026-05-15' = {
  name: 'kv-familyhub-${suffix}'
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    // Standard: per-operation billing, about 2p per 10,000 reads. Premium (HSM-backed) would be paid monthly.
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    // Soft delete can't be turned off; the shortest window keeps a deleted vault's name free again soonest.
    // No purge protection, so the vault can always be removed for good.
    softDeleteRetentionInDays: 7
    publicNetworkAccess: 'Enabled'
  }
}

resource adminCanUseSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, adminObjectId, keyVaultSecretsOfficer)
  scope: vault
  properties: {
    principalId: adminObjectId
    principalType: 'User'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsOfficer)
  }
}

resource adminCanUseCertificates 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, adminObjectId, keyVaultCertificatesOfficer)
  scope: vault
  properties: {
    principalId: adminObjectId
    principalType: 'User'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultCertificatesOfficer)
  }
}

resource workspace 'Microsoft.OperationalInsights/workspaces@2026-03-01' = {
  name: 'log-familyhub'
  location: location
  tags: tags
  properties: {
    // Pay-as-you-go is the only SKU new workspaces can have; the first 5 GB a month are free, and the cap keeps it there.
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: retentionDays
    workspaceCapping: {
      dailyQuotaGb: json(dailyCapGb)
    }
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-familyhub'
  location: location
  tags: tags
  kind: 'other'
  properties: {
    Application_Type: 'other'
    WorkspaceResourceId: workspace.id
    RetentionInDays: retentionDays
  }
}

// The setup scripts copy this to the Pi; it's the only Azure credential the Pi holds.
resource insightsConnectionString 'Microsoft.KeyVault/vaults/secrets@2026-05-15' = {
  parent: vault
  name: 'appinsights-connection-string'
  properties: {
    value: insights.properties.ConnectionString
  }
}

module backend 'backend.bicep' = {
  name: 'familyhub-backend'
  params: {
    location: location
    suffix: suffix
    appInsightsName: insights.name
    adminObjectId: adminObjectId
    entraTenantId: entraTenantId
    entraSubdomain: entraSubdomain
    apiClientId: apiClientId
    appClientId: appClientId
    ideasTokenReady: ideasTokenReady
    alexaSkillId: alexaSkillId
    keyVaultName: vault.name
    familyAppUrl: 'https://${familyApp.properties.defaultHostname}'
  }
}

// The family app's files (ADR 0010), on Static Web Apps' free plan: 100 GB a month, no overage. It isn't offered in
// UK South, and West Europe, its only European region, wasn't taking new customers on 22 November 2026, so it's East
// US 2 (Ross). That only holds the resource's settings: the files are code, not the Household's data, served from
// Azure's edge. The pipeline deploys them with a deployment token it reads at the time, so the token isn't stored.
resource familyApp 'Microsoft.Web/staticSites@2025-03-01' = {
  name: 'swa-familyhub-${suffix}'
  location: 'eastus2'
  tags: tags
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    // Deployed by the Azure DevOps pipeline (ADR 0008), not Static Web Apps' own GitHub workflow.
    provider: 'None'
    stagingEnvironmentPolicy: 'Disabled'
    allowConfigFileUpdates: true
  }
}

output keyVaultName string = vault.name
output keyVaultUri string = vault.properties.vaultUri
output appInsightsName string = insights.name
output functionAppName string = backend.outputs.functionAppName
output apiUrl string = backend.outputs.apiUrl
output photosAccountName string = backend.outputs.photosAccountName
output familyAppName string = familyApp.name
output familyAppUrl string = 'https://${familyApp.properties.defaultHostname}'
