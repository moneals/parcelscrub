// Container Apps environment (Consumption workload profile) + ingest Container Apps Jobs, all from one image.
//   backfill (manual, 24 h) | delta (every 3 h, 30 min) | nightly (07:00 UTC, 2 h) | migrate (manual, 30 min)
//   scaler (every 30 min, 10 min): returns Cosmos from its temporary backfill tier once the backfill is done
// Until the first `az acr build`, containerImage is empty and a public placeholder image is used (no registry, no args).
param location string
param tags object
param environmentName string
param logAnalyticsName string
param identityId string
param identityClientId string
@description('Ingest identity principal ID: granted Reader on the backfill job so the scaler can see running executions.')
param identityPrincipalId string
param registryLoginServer string
param containerImage string
@description('Deploy the dedicated-cluster scaler. Must be disabled for a shared cluster.')
param enableScaler bool = true
@description('Optional Key Vault secrets exposed to the jobs as env vars: [{ name, env, url }] (url = versionless secret URL).')
param keyVaultSecrets array = []
param jobNames object
param appSettings object

var placeholderImage = 'mcr.microsoft.com/k8se/quickstart-jobs:latest'
var isPlaceholder = empty(containerImage)
var image = isPlaceholder ? placeholderImage : containerImage

// Resolved by Container Apps through the ingest identity (Key Vault Secrets User), never stored in the template.
var secrets = map(keyVaultSecrets, s => {
  name: s.name
  keyVaultUrl: s.url
  identity: identityId
})

var env = concat(
  [
    { name: 'AZURE_CLIENT_ID', value: identityClientId }
    { name: 'SCALE_DOWN_WATCH_JOB_IDS', value: join([resourceId('Microsoft.App/jobs', jobNames.backfill), resourceId('Microsoft.App/jobs', jobNames.delta), resourceId('Microsoft.App/jobs', jobNames.nightly)], ',') }
  ],
  map(items(appSettings), s => { name: s.key, value: s.value }),
  map(keyVaultSecrets, s => { name: s.env, secretRef: s.name })
)

var registries = isPlaceholder
  ? []
  : [
      {
        server: registryLoginServer
        identity: identityId
      }
    ]

var standard = { cpu: '2.0', memory: '4Gi' }

var jobs = [
  {
    name: jobNames.backfill
    triggerType: 'Manual'
    cron: ''
    timeout: 86400 // 24 h: the 311 datasets are ~23M rows each
    retries: 0
    resources: standard
    args: [
      'backfill'
      'reference'
    ]
  }
  {
    name: jobNames.delta
    triggerType: 'Schedule'
    cron: '0 */3 * * *'
    timeout: 1800
    retries: 0
    resources: standard
    args: [
      'delta'
    ]
  }
  {
    name: jobNames.nightly
    triggerType: 'Schedule'
    cron: '0 7 * * *'
    timeout: 7200
    retries: 0
    resources: standard
    args: [
      'nightly'
    ]
  }
  {
    name: jobNames.migrate
    triggerType: 'Manual'
    cron: ''
    timeout: 1800
    retries: 1
    resources: standard
    args: [
      'migrate'
    ]
  }
  {
    name: jobNames.scaler
    triggerType: 'Schedule'
    cron: '15,45 * * * *'
    timeout: 600
    retries: 0
    resources: { cpu: '0.25', memory: '0.5Gi' }
    args: [
      'scale-down-when-idle'
    ]
  }
]

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2025-02-01' existing = {
  name: logAnalyticsName
}

resource environment 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: environmentName
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalytics.properties.customerId
        sharedKey: logAnalytics.listKeys().primarySharedKey
      }
    }
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    zoneRedundant: false
  }
}

var enabledJobs = filter(jobs, job => enableScaler || job.name != jobNames.scaler)

resource ingestJobs 'Microsoft.App/jobs@2025-01-01' = [
  for job in enabledJobs: {
    name: job.name
    location: location
    tags: tags
    identity: {
      type: 'UserAssigned'
      userAssignedIdentities: {
        '${identityId}': {}
      }
    }
    properties: {
      environmentId: environment.id
      workloadProfileName: 'Consumption'
      configuration: {
        triggerType: job.triggerType
        replicaTimeout: job.timeout
        replicaRetryLimit: job.retries
        manualTriggerConfig: job.triggerType == 'Manual'
          ? {
              parallelism: 1
              replicaCompletionCount: 1
            }
          : null
        scheduleTriggerConfig: job.triggerType == 'Schedule'
          ? {
              cronExpression: job.cron
              parallelism: 1
              replicaCompletionCount: 1
            }
          : null
        registries: registries
        secrets: secrets
      }
      template: {
        containers: [
          {
            name: 'ingest'
            image: image
            args: isPlaceholder ? null : job.args
            env: env
            resources: {
              cpu: json(job.resources.cpu)
              memory: job.resources.memory
            }
          }
        ]
      }
    }
  }
]

// Reader on the backfill/delta/nightly jobs only (list executions); the cluster tier permission lives in cosmos.bicep.
resource scalerJobReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = [
  for i in range(0, 3): {
    name: guid(ingestJobs[i].id, identityPrincipalId, 'acdd72a7-3385-48ef-bd42-f606fba81ae7')
    scope: ingestJobs[i]
    properties: {
      roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'acdd72a7-3385-48ef-bd42-f606fba81ae7')
      principalId: identityPrincipalId
      principalType: 'ServicePrincipal'
    }
  }
]

output environmentId string = environment.id
output image string = image
