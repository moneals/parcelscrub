// Links the Flex Function App to the Static Web App as its "bring your own functions" backend.
// SWA then proxies /api/* (including the /building/*, /issue/* and /sitemap* rewrites in staticwebapp.config.json)
// to the Function App and configures the Function App's authentication so it only accepts SWA-forwarded traffic.
param staticWebAppName string
param functionAppId string
param location string

resource staticWebApp 'Microsoft.Web/staticSites@2024-11-01' existing = {
  name: staticWebAppName
}

resource linkedBackend 'Microsoft.Web/staticSites/linkedBackends@2024-11-01' = {
  parent: staticWebApp
  name: 'api'
  properties: {
    backendResourceId: functionAppId
    region: location
  }
}

output backendResourceId string = linkedBackend.properties.backendResourceId
