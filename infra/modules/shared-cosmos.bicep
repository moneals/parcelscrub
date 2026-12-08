// Register ParcelScrub identities on the existing shared cluster without managing the cluster itself.
param clusterName string
param servicePrincipalIds array
param deployerPrincipalId string

resource cluster 'Microsoft.DocumentDB/mongoClusters@2025-09-01' existing = {
  name: clusterName
}

@batchSize(1)
resource servicePrincipalUsers 'Microsoft.DocumentDB/mongoClusters/users@2025-09-01' = [
  for principalId in servicePrincipalIds: {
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
  }
]

resource deployerUser 'Microsoft.DocumentDB/mongoClusters/users@2025-09-01' = if (!empty(deployerPrincipalId)) {
  parent: cluster
  name: empty(deployerPrincipalId) ? 'none' : deployerPrincipalId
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

output host string = '${cluster.name}.global.mongocluster.cosmos.azure.com'
output id string = cluster.id
