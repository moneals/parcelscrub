// Azure Cosmos DB for MongoDB vCore (Azure DocumentDB): burstable tier (M20 normally), 128 GiB, HA disabled, 1 shard.
// Microsoft Entra ID authentication ONLY (native/SCRAM auth disabled, no admin password). TLS is always on.
// Network: public access + the 'Allow all Azure services' 0.0.0.0 rule (user-accepted; see plan assumptions).
param location string
param tags object
param clusterName string

@description('Compute tier. deploy.ps1 passes the live tier so a redeploy never undoes a temporary scale-up (M25 during backfill).')
param computeTier string = 'M20'

@description('Principal allowed to change the compute tier (ingest identity, for the scheduled scale-down). Empty = skip.')
param tierOperatorPrincipalId string = ''

@description('Managed identity principal IDs to register as Entra users (root on admin).')
param entraServicePrincipalIds array

@description('Optional deploying-user object ID to register as an Entra user (ops access). Empty = skip.')
param entraUserPrincipalId string = ''

resource cluster 'Microsoft.DocumentDB/mongoClusters@2025-09-01' = {
  name: clusterName
  location: location
  tags: tags
  properties: {
    serverVersion: '7.0'
    createMode: 'Default'
    authConfig: {
      allowedModes: [
        'MicrosoftEntraID'
      ]
    }
    compute: {
      tier: computeTier
    }
    storage: {
      sizeGb: 128
    }
    sharding: {
      shardCount: 1
    }
    highAvailability: {
      targetMode: 'Disabled'
    }
    publicNetworkAccess: 'Enabled'
  }
}

resource allowAzureServices 'Microsoft.DocumentDB/mongoClusters/firewallRules@2025-09-01' = {
  parent: cluster
  name: 'AllowAllAzureServicesAndResourcesWithinAzureIps'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

// Cluster control-plane operations are serialized: create users one at a time, after the firewall rule.
@batchSize(1)
resource servicePrincipalUsers 'Microsoft.DocumentDB/mongoClusters/users@2025-09-01' = [
  for principalId in entraServicePrincipalIds: {
    parent: cluster
    name: principalId
    properties: {
      identityProvider: {
        type: 'MicrosoftEntraID'
        properties: {
          principalType: 'ServicePrincipal'
        }
      }
      roles: [
        {
          db: 'admin'
          role: 'root'
        }
      ]
    }
    dependsOn: [
      allowAzureServices
    ]
  }
]

resource deployerUser 'Microsoft.DocumentDB/mongoClusters/users@2025-09-01' = if (!empty(entraUserPrincipalId)) {
  parent: cluster
  name: empty(entraUserPrincipalId) ? 'none' : entraUserPrincipalId
  properties: {
    identityProvider: {
      type: 'MicrosoftEntraID'
      properties: {
        principalType: 'User'
      }
    }
    roles: [
      {
        db: 'admin'
        role: 'root'
      }
    ]
  }
  dependsOn: [
    servicePrincipalUsers
  ]
}

// Contributor on this cluster only: the scale-down job PATCHes properties.compute.tier (no built-in narrower role).
resource tierOperator 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(tierOperatorPrincipalId)) {
  name: guid(cluster.id, tierOperatorPrincipalId, 'b24988ac-6180-42a0-ab88-20f7382dd24c')
  scope: cluster
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b24988ac-6180-42a0-ab88-20f7382dd24c')
    principalId: tierOperatorPrincipalId
    principalType: 'ServicePrincipal'
  }
}

output name string = cluster.name
output id string = cluster.id
// SRV host used by the app's MONGODB-OIDC connection (mongodb+srv://<host>/).
output host string = '${cluster.name}.global.mongocluster.cosmos.azure.com'
