// Container Apps environment (Consumption workload profile) + ingest Container Apps Jobs, all from one image.
//   backfill (manual, 8 h)  | delta (hourly cron, 45 min) | nightly (07:00 UTC, 2 h) | migrate (manual, 30 min)
// Until the first `az acr build`, containerImage is empty and a public placeholder image is used (no registry, no args).
param location string
param tags object
param environmentName string
param logAnalyticsName string
param identityId string
param identityClientId string
param registryLoginServer string
param containerImage string
@description('Versionless Key Vault secret URL for the Socrata app token, or empty to run without one.')
param socrataAppTokenSecretUrl string = ''
param jobNames object
param appSettings object

var placeholderImage = 'mcr.microsoft.com/k8se/quickstart-jobs:latest'
var isPlaceholder = empty(containerImage)
var image = isPlaceholder ? placeholderImage : containerImage
var useToken = !empty(socrataAppTokenSecretUrl)

// Resolved by Container Apps through the ingest identity (Key Vault Secrets User), never stored in the template.
var secrets = useToken
  ? [
      {
        name: 'socrata-app-token'
        keyVaultUrl: socrataAppTokenSecretUrl
        identity: identityId
      }
    ]
  : []

var env = concat(
  [
    { name: 'AZURE_CLIENT_ID', value: identityClientId }
  ],
  map(items(appSettings), s => { name: s.key, value: s.value }),
  useToken ? [{ name: 'SOCRATA_APP_TOKEN', secretRef: 'socrata-app-token' }] : []
)

var registries = isPlaceholder
  ? []
  : [
      {
        server: registryLoginServer
        identity: identityId
      }
    ]

var jobs = [
  {
    name: jobNames.backfill
    triggerType: 'Manual'
    cron: ''
    timeout: 86400 // 24 h: the 311 datasets are ~23M rows each
    retries: 0
    args: [
      'backfill'
      'reference'
    ]
  }
  {
    name: jobNames.delta
    triggerType: 'Schedule'
    cron: '0 * * * *'
    timeout: 2700
    retries: 0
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
    args: [
      'migrate'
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

resource ingestJobs 'Microsoft.App/jobs@2025-01-01' = [
  for job in jobs: {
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
              cpu: json('2.0')
              memory: '4Gi'
            }
          }
        ]
      }
    }
  }
]

output environmentId string = environment.id
output image string = image
