// Azure Cosmos DB for MongoDB vCore (Azure DocumentDB): M20 burstable, 128 GiB, HA disabled, 1 shard.
// Microsoft Entra ID authentication ONLY (native/SCRAM auth disabled, no admin password). TLS is always on.
// Network: public access + the 'Allow all Azure services' 0.0.0.0 rule (user-accepted; see plan assumptions).
param location string
param tags object
param clusterName string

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
      tier: 'M20'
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

output name string = cluster.name
// SRV host used by the app's MONGODB-OIDC connection (mongodb+srv://<host>/).
output host string = '${cluster.name}.global.mongocluster.cosmos.azure.com'
