// Azure Static Web Apps (Standard) — detached, token-based deploys of web/dist (static content only).
// The api is NOT a managed SWA api: /api/* is served by the linked Flex Function App (swa-linked-backend.bicep).
param location string
param tags object
param staticWebAppName string

resource staticWebApp 'Microsoft.Web/staticSites@2024-11-01' = {
  name: staticWebAppName
  location: location
  tags: tags
  sku: {
    name: 'Standard'
    tier: 'Standard'
  }
  properties: {} // detached deploy: no repositoryUrl / branch / buildProperties
}

output name string = staticWebApp.name
output id string = staticWebApp.id
output defaultHostname string = staticWebApp.properties.defaultHostname
