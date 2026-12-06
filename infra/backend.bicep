// The family app's backend (ADR 0010): a function app on Azure Functions Flex Consumption that runs the
// FastAPI app in backend/ (ADR 0011), the storage account Flex needs for its deployment package and the
// host's own state, Cosmos DB for the lists, Web PubSub to tell clients something changed, and a storage account
// of its own for the Household's photos (ADR 0019). The function app is inside Flex's free grant, and Cosmos DB
// and Web PubSub are on free tiers; the host's storage account is billed at standard rates, pennies a month, which
// Ross approved on 17 November 2026 (ADR 0008), and the photos account at under 1p a month per 1,000 photos,
// capped by the API at 5,000 photos, which he approved on 1 December 2026 (ADR 0019). resources.bicep deploys
// this.

targetScope = 'resourceGroup'

@description('Where the resources live.')
param location string = resourceGroup().location

@description('A short suffix that keeps the globally unique names unique.')
param suffix string

@description('The Application Insights resource the function app sends its telemetry to.')
param appInsightsName string

@description('The Entra object ID of the person who runs the setup. They can read and write items in Cosmos DB, to add the Household accounts in Data Explorer.')
param adminObjectId string

@description('The ID of the FamilyHub External ID tenant, which signs in Members and the Hub (the sign-in runbook). Empty until that is set up, and while it is empty the API refuses anything that needs sign-in.')
param entraTenantId string = ''

@description('The subdomain of the External ID tenant, as in <subdomain>.ciamlogin.com.')
param entraSubdomain string = ''

@description('The client ID of the FamilyHub API app registration: the audience its access tokens are for.')
param apiClientId string = ''

@description('The client ID of the FamilyHub app registration, which the backend signs Members in as, a confidential client (ADR 0016). Its secret is family-app-client-secret in the Key Vault (the sign-in runbook).')
param appClientId string = ''

@description('The Key Vault holding family-app-client-secret, which the API reads through a Key Vault reference.')
param keyVaultName string

@description('Whether devops-ideas-token, the Azure DevOps personal access token for the Household\'s ideas (ADR 0018), is in the Key Vault yet (the ideas runbook). Until it is, the API can\'t be given a role on it, and its ideas endpoints say 503.')
param ideasTokenReady bool = false

@description('The family app\'s address on Static Web Apps, such as https://lively-beach-0.azurestaticapps.net. The API answers CORS for it.')
param familyAppUrl string = ''

@description('The ID of the private "Family Hub" Alexa skill (amzn1.ask.skill...) from the Alexa developer console (ADR 0020). Not a secret. The API answers only that skill, and while it is empty, /alexa says 503.')
param alexaSkillId string = ''

var tags = {
  project: 'familyhub'
}

// The container Flex reads the app's zip package from. The pipeline deploys into it.
var deploymentContainer = 'deployments'

// Built-in role: full access to blobs, which the Functions host needs for its own state, and for reading the
// deployment package.
var storageBlobDataOwner = 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b'

// Built-in role: read, write and delete blobs, and get a user delegation key to sign SAS URLs with. Given to the
// function app on the photos account alone (ADR 0019).
var storageBlobDataContributor = 'ba92f5b4-2d11-453d-a403-e96b0029c9fe'

// The container the Household's photos are in, one blob per photo (ADR 0019).
var photosContainer = 'photos'

// Built-in role: send messages and hand out client access tokens through Web PubSub.
var webPubSubServiceOwner = '12cf5a90-567b-43ae-8102-96cf46c7d9b4'

// Built-in role: read secrets' values, nothing else. Given on each secret the API needs, not the whole vault,
// which holds the Hub's private key too.
var keyVaultSecretsUser = '4633458b-17de-408a-b874-0445c86b69e6'

// The FamilyHub app registration's client secret, made by hand (the sign-in runbook, step 5).
var clientSecretName = 'family-app-client-secret'

// The Azure DevOps personal access token for the Household's ideas (ADR 0018), made by hand (the ideas runbook):
// Work Items (Read & write) only.
var devopsTokenName = 'devops-ideas-token'

// The private board the ideas go on. Not secret: ways of working names it.
var devopsOrganizationUrl = 'https://rossgraham.visualstudio.com'
var devopsProject = 'FamilyHub'

// Where signing in may return to: the family app, and its dev server on the PC.
var familyAppOrigins = filter([familyAppUrl, 'http://localhost:5173'], origin => !empty(origin))

// Cosmos DB's own built-in data role, not an Azure role: read and write items, nothing else.
var cosmosDataContributor = '00000000-0000-0000-0000-000000000002'

// The one database, which the containers share.
var databaseName = 'familyhub'

// Cosmos DB's free tier covers 1000 RU/s for the account's lifetime.
var freeThroughput = 1000

resource insights 'Microsoft.Insights/components@2020-02-02' existing = {
  name: appInsightsName
}

resource storage 'Microsoft.Storage/storageAccounts@2025-06-01' = {
  name: 'stfamilyhub${suffix}'
  location: location
  tags: tags
  // General-purpose v2, locally redundant: the cheapest kind Flex accepts.
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    accessTier: 'Hot'
    // No keys: the function app signs in with its managed identity, so there's no secret to leak.
    allowSharedKeyAccess: false
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    defaultToOAuthAuthentication: true
  }

  resource blobs 'blobServices' = {
    name: 'default'

    resource deployments 'containers' = {
      name: deploymentContainer
    }
  }
}

// The Household's photos (ADR 0019), apart from the host's state so their CORS and costs stay separate. Phones
// upload straight to it, and the Hub reads from it, with short-lived user-delegation SAS URLs the API signs. No
// keys, no public access: a user delegation SAS is the one kind of SAS that works with shared key off. Billed at
// standard rates (Hot LRS, about £0.0146 a GB a month), and the API refuses uploads past 5,000 photos, about 2.5
// GB, about 4p a month (Ross, 1 December 2026).
resource photos 'Microsoft.Storage/storageAccounts@2025-06-01' = {
  name: 'stfhphotos${suffix}'
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    accessTier: 'Hot'
    allowSharedKeyAccess: false
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    defaultToOAuthAuthentication: true
  }

  resource blobs 'blobServices' = {
    name: 'default'
    properties: {
      // Phones upload from the family app with a PUT. The Hub reads server side, and needs no CORS.
      cors: {
        corsRules: [
          {
            allowedOrigins: familyAppOrigins
            allowedMethods: ['PUT']
            allowedHeaders: ['content-type', 'x-ms-blob-type', 'x-ms-blob-content-type', 'x-ms-version', 'x-ms-date', 'x-ms-client-request-id']
            exposedHeaders: ['x-ms-request-id', 'x-ms-version']
            maxAgeInSeconds: 3600
          }
        ]
      }
    }

    resource photosBlobs 'containers' = {
      name: photosContainer
      properties: {
        publicAccess: 'None'
      }
    }
  }
}

resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2025-10-15' = {
  name: 'cosmos-familyhub-${suffix}'
  location: location
  tags: tags
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    // Free tier: one account per subscription, and it can only be chosen when the account is created.
    enableFreeTier: true
    // The account can never be given more than the free tier's throughput, so it can't start costing money.
    capacity: {
      totalThroughputLimit: freeThroughput
    }
    locations: [
      {
        locationName: location
        failoverPriority: 0
        isZoneRedundant: false
      }
    ]
    consistencyPolicy: {
      defaultConsistencyLevel: 'Session'
    }
    // No keys: the function app signs in with its managed identity.
    disableLocalAuth: true
    disableKeyBasedMetadataWriteAccess: true
    minimalTlsVersion: 'Tls12'
    publicNetworkAccess: 'Enabled'
    // Periodic backup's two copies are free. Once a day, kept two days, so a broken list noticed up to two
    // days later can still be restored, by a support request, losing up to a day's changes (decided 22
    // November 2026).
    backupPolicy: {
      type: 'Periodic'
      periodicModeProperties: {
        backupIntervalInMinutes: 1440
        backupRetentionIntervalInHours: 48
        backupStorageRedundancy: 'Local'
      }
    }
  }

  resource database 'sqlDatabases' = {
    name: databaseName
    properties: {
      resource: {
        id: databaseName
      }
      // Provisioned throughput shared by the database's containers: serverless accounts can't use the free tier.
      options: {
        throughput: freeThroughput
      }
    }

    // The Household's accounts: which Member each account in the External ID tenant is (ADR 0014). Items are
    // added by hand, as the sign-in runbook says. On the database's shared throughput.
    resource accounts 'containers' = {
      name: 'accounts'
      properties: {
        resource: {
          id: 'accounts'
          // Each item's id is the account's Object ID, so a sign-in's lookup is a point read.
          partitionKey: {
            paths: ['/id']
            kind: 'Hash'
          }
        }
      }
    }

    // The shared lists: one partition per list, holding its counter, items and log of operations, so they can
    // be written together in a transactional batch. On the database's shared throughput.
    resource lists 'containers' = {
      name: 'lists'
      properties: {
        resource: {
          id: 'lists'
          partitionKey: {
            paths: ['/listId']
            kind: 'Hash'
          }
        }
      }
    }

    // Sign-in held by the backend (ADR 0016): sign-in flows, one-time codes and phones' sessions, keyed by /id so
    // each is a point read. Every item carries its own ttl: 10 minutes, 2 minutes, and 90 days that start again
    // each time a session is checked. On the database's shared throughput.
    resource sessions 'containers' = {
      name: 'sessions'
      properties: {
        resource: {
          id: 'sessions'
          partitionKey: {
            paths: ['/id']
            kind: 'Hash'
          }
          // On, with each item's own ttl. An item without one would last 90 days.
          defaultTtl: 7776000
        }
      }
    }
  }
}

resource webPubSub 'Microsoft.SignalRService/webPubSub@2024-03-01' = {
  name: 'wps-familyhub-${suffix}'
  location: location
  tags: tags
  // Free: 20 connections at once and 20,000 messages a day, which is plenty for the Hub and a few phones.
  sku: {
    name: 'Free_F1'
    tier: 'Free'
    capacity: 1
  }
  properties: {
    // No keys: the function app signs in with its managed identity.
    disableLocalAuth: true
    publicNetworkAccess: 'Enabled'
  }
}

resource plan 'Microsoft.Web/serverfarms@2025-03-01' = {
  name: 'asp-familyhub'
  location: location
  tags: tags
  kind: 'functionapp'
  sku: {
    tier: 'FlexConsumption'
    name: 'FC1'
  }
  properties: {
    // Linux.
    reserved: true
  }
}

resource api 'Microsoft.Web/sites@2025-03-01' = {
  name: 'func-familyhub-${suffix}'
  location: location
  tags: tags
  kind: 'functionapp,linux'
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      // The origins the browser may call the API from (AB#56): the family app, and its dev server on the PC. The
      // Functions host answers the browser's OPTIONS preflight itself, before FastAPI sees it, so CORS has to be the
      // platform's. FastAPI's own CORS is for the PC only (ALLOWED_ORIGINS), as both at once would send the header
      // twice, which browsers refuse. Bearer tokens only, never cookies.
      cors: {
        allowedOrigins: familyAppOrigins
        supportCredentials: false
      }
      appSettings: [
        // The host's own state, reached with the managed identity rather than a connection string.
        {
          name: 'AzureWebJobsStorage__accountName'
          value: storage.name
        }
        {
          name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
          value: insights.properties.ConnectionString
        }
        {
          name: 'COSMOS_ENDPOINT'
          value: cosmos.properties.documentEndpoint
        }
        {
          name: 'COSMOS_DATABASE'
          value: databaseName
        }
        {
          name: 'WEBPUBSUB_ENDPOINT'
          value: 'https://${webPubSub.properties.hostName}'
        }
        // Sign-in (ADR 0010). None of these is secret.
        {
          name: 'ENTRA_TENANT_ID'
          value: entraTenantId
        }
        {
          name: 'ENTRA_SUBDOMAIN'
          value: entraSubdomain
        }
        {
          name: 'API_CLIENT_ID'
          value: apiClientId
        }
        // Sign-in held by the backend (ADR 0016). The secret is a Key Vault reference, resolved with the managed
        // identity, so it's never in Bicep, the pipeline or the app's settings as text.
        {
          name: 'APP_CLIENT_ID'
          value: appClientId
        }
        {
          name: 'APP_CLIENT_SECRET'
          value: empty(appClientId) ? '' : '@Microsoft.KeyVault(VaultName=${keyVaultName};SecretName=${clientSecretName})'
        }
        // The Household's ideas on the board (ADR 0018). The token is a Key Vault reference, like the client
        // secret, so it's never in Bicep, the pipeline or the app's settings as text.
        {
          name: 'DEVOPS_ORGANIZATION_URL'
          value: devopsOrganizationUrl
        }
        {
          name: 'DEVOPS_PROJECT'
          value: devopsProject
        }
        {
          name: 'DEVOPS_TOKEN'
          value: ideasTokenReady ? '@Microsoft.KeyVault(VaultName=${keyVaultName};SecretName=${devopsTokenName})' : ''
        }
        {
          name: 'FAMILY_APP_ORIGINS'
          value: join(familyAppOrigins, ',')
        }
        // The photos account (ADR 0019), reached with the managed identity.
        {
          name: 'PHOTOS_BLOB_URL'
          value: photos.properties.primaryEndpoints.blob
        }
        // The Alexa skill the API answers (ADR 0020). Empty until it's made in the developer console.
        {
          name: 'ALEXA_SKILL_ID'
          value: alexaSkillId
        }
      ]
    }
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}${deploymentContainer}'
          authentication: {
            type: 'SystemAssignedIdentity'
          }
        }
      }
      scaleAndConcurrency: {
        // One instance is plenty for a family, and keeps a bug that loops from costing much (ADR 0011).
        maximumInstanceCount: 1
        // The smallest size. Each execution is billed as at least 1 second of this.
        instanceMemoryMB: 512
        triggers: {
          http: {
            // How many requests the one instance takes at once. Python's default is 1, and with only one instance
            // that left requests waiting up to a minute, or failing with a 503 after 60 seconds, even one at a time
            // (measured 17 November 2026). FastAPI handles many at once, so 16 is well within it.
            perInstanceConcurrency: 16
          }
        }
      }
      runtime: {
        name: 'python'
        version: '3.12'
      }
    }
  }
}

resource apiCanUseBlobs 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, api.id, storageBlobDataOwner)
  scope: storage
  properties: {
    principalId: api.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', storageBlobDataOwner)
  }
}

// On the photos account alone: the API checks, deletes and signs SAS URLs for its blobs (ADR 0019).
resource apiCanUsePhotos 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(photos.id, api.id, storageBlobDataContributor)
  scope: photos
  properties: {
    principalId: api.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', storageBlobDataContributor)
  }
}

resource apiCanUseWebPubSub 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(webPubSub.id, api.id, webPubSubServiceOwner)
  scope: webPubSub
  properties: {
    principalId: api.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', webPubSubServiceOwner)
  }
}

resource vault 'Microsoft.KeyVault/vaults@2026-05-15' existing = {
  name: keyVaultName

  resource clientSecret 'secrets' existing = {
    name: clientSecretName
  }

  resource devopsToken 'secrets' existing = {
    name: devopsTokenName
  }
}

// Only once there's an app registration to sign in as, as the secret has to exist first (the sign-in runbook).
resource apiCanReadClientSecret 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(appClientId)) {
  name: guid(vault::clientSecret.id, api.id, keyVaultSecretsUser)
  scope: vault::clientSecret
  properties: {
    principalId: api.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUser)
  }
}

// Only once the token is in the vault, as a role can't be given on a secret that doesn't exist (the ideas runbook).
resource apiCanReadDevopsToken 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (ideasTokenReady) {
  name: guid(vault::devopsToken.id, api.id, keyVaultSecretsUser)
  scope: vault::devopsToken
  properties: {
    principalId: api.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUser)
  }
}

resource apiCanUseCosmos 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2025-10-15' = {
  parent: cosmos
  name: guid(cosmos.id, api.id, cosmosDataContributor)
  properties: {
    principalId: api.identity.principalId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/${cosmosDataContributor}'
    scope: cosmos.id
  }
}

// Ross adds the Household's accounts by hand in Data Explorer (the sign-in runbook, step 8). With keys off, Data
// Explorer signs in as him, so he needs the same data role.
resource adminCanUseCosmos 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2025-10-15' = {
  parent: cosmos
  name: guid(cosmos.id, adminObjectId, cosmosDataContributor)
  properties: {
    principalId: adminObjectId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/${cosmosDataContributor}'
    scope: cosmos.id
  }
}

output functionAppName string = api.name
output photosAccountName string = photos.name
output apiUrl string = 'https://${api.properties.defaultHostName}'
