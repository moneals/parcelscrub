// User-assigned managed identities: one for the Function App (api), one for the ingest Container Apps Jobs.
param location string
param tags object
param apiIdentityName string
param ingestIdentityName string

resource apiIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: apiIdentityName
  location: location
  tags: tags
}

resource ingestIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: ingestIdentityName
  location: location
  tags: tags
}

output apiIdentityId string = apiIdentity.id
output apiPrincipalId string = apiIdentity.properties.principalId
output apiClientId string = apiIdentity.properties.clientId
output ingestIdentityId string = ingestIdentity.id
output ingestPrincipalId string = ingestIdentity.properties.principalId
output ingestClientId string = ingestIdentity.properties.clientId
