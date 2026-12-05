// Azure Functions on Flex Consumption (FC1, Linux) for api/ — Node 22, v4 programming model, HTTP only.
// Identity: user-assigned managed identity for host storage, deployment storage, Key Vault references and app code
// (DefaultAzureCredential picks it up via AZURE_CLIENT_ID). No connection strings or keys.
// ⛔ Flex: no FUNCTIONS_WORKER_RUNTIME / FUNCTIONS_EXTENSION_VERSION / WEBSITE_RUN_FROM_PACKAGE / content-share settings.
param location string
param tags object
param functionAppName string
param planName string
param identityId string
param identityClientId string
param storageAccountName string
param blobEndpoint string
param deploymentContainerName string
param appInsightsConnectionString string
param publicBaseUrl string
@description('SWA default hostname URL: the renderer reads index.html from the origin, not through the CDN.')
param swaOriginUrl string
param cosmosHost string
param cosmosDatabase string
param keyVaultName string
param acsEndpoint string
param acsEmailSender string
@description('Expose GOOGLE-MAPS-EMBED-KEY (Key Vault) as GOOGLE_MAPS_EMBED_KEY. deploy.ps1 sets true only when the secret exists.')
param useGoogleMapsEmbedKey bool = false
@description('Expose RAPIDAPI-PROXY-SECRET (Key Vault) as RAPIDAPI_PROXY_SECRET. deploy.ps1 sets true only when the secret exists.')
param useRapidApiProxySecret bool = false
param instanceMemoryMB int = 2048
param maximumInstanceCount int = 40

// Unversioned Key Vault references: the platform refreshes them (within 24 h) after a secret is updated.
var kvRef = '@Microsoft.KeyVault(VaultName=${keyVaultName};SecretName='

resource flexPlan 'Microsoft.Web/serverfarms@2024-11-01' = {
  name: planName
  location: location
  tags: tags
  kind: 'functionapp'
  sku: {
    tier: 'FlexConsumption'
    name: 'FC1'
  }
  properties: {
    reserved: true
  }
}

resource functionApp 'Microsoft.Web/sites@2024-11-01' = {
  name: functionAppName
  location: location
  tags: tags
  kind: 'functionapp,linux'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${identityId}': {}
    }
  }
  properties: {
    serverFarmId: flexPlan.id
    httpsOnly: true
    keyVaultReferenceIdentity: identityId
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      http20Enabled: true
      // Browser traffic arrives same-origin through the SWA linked backend; allow the SWA origin for direct calls.
      cors: {
        allowedOrigins: [
          publicBaseUrl
        ]
        supportCredentials: false
      }
      appSettings: concat([
        // Identity-based host storage (shared-key access is disabled on the account).
        { name: 'AzureWebJobsStorage__accountName', value: storageAccountName }
        { name: 'AzureWebJobsStorage__credential', value: 'managedidentity' }
        { name: 'AzureWebJobsStorage__clientId', value: identityClientId }
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: appInsightsConnectionString }
        // DefaultAzureCredential -> ManagedIdentityCredential(user-assigned)
        { name: 'AZURE_CLIENT_ID', value: identityClientId }
        { name: 'AZURE_FUNCTIONS_ENVIRONMENT', value: 'Production' }
        { name: 'NODE_ENV', value: 'production' }
        { name: 'LOG_LEVEL', value: 'info' }
        { name: 'PUBLIC_BASE_URL', value: publicBaseUrl }
        { name: 'SWA_ORIGIN_URL', value: swaOriginUrl }
        { name: 'COSMOSDB_HOST', value: cosmosHost }
        { name: 'COSMOSDB_DATABASE', value: cosmosDatabase }
        { name: 'STORAGE_ACCOUNT_URL', value: blobEndpoint }
        { name: 'ACS_ENDPOINT', value: acsEndpoint }
        { name: 'ACS_EMAIL_SENDER', value: acsEmailSender }
        { name: 'STRIPE_SECRET_KEY', value: '${kvRef}STRIPE-SECRET-KEY)' }
        { name: 'STRIPE_WEBHOOK_SECRET', value: '${kvRef}STRIPE-WEBHOOK-SECRET)' }
        { name: 'REPORT_SIGNING_KEY', value: '${kvRef}REPORT-SIGNING-KEY)' }
      ], useGoogleMapsEmbedKey ? [{ name: 'GOOGLE_MAPS_EMBED_KEY', value: '${kvRef}GOOGLE-MAPS-EMBED-KEY)' }] : [],
      useRapidApiProxySecret ? [{ name: 'RAPIDAPI_PROXY_SECRET', value: '${kvRef}RAPIDAPI-PROXY-SECRET)' }] : [])
    }
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${blobEndpoint}${deploymentContainerName}'
          authentication: {
            type: 'UserAssignedIdentity'
            userAssignedIdentityResourceId: identityId
          }
        }
      }
      scaleAndConcurrency: {
        instanceMemoryMB: instanceMemoryMB
        maximumInstanceCount: maximumInstanceCount
      }
      runtime: {
        name: 'node'
        version: '22'
      }
    }
  }
}

output id string = functionApp.id
output name string = functionApp.name
output defaultHostname string = functionApp.properties.defaultHostName
