// Operational alerts → one email action group (the deploying user).
//   1. Site down: availability test on https://<public host>/api/health from 3 regions (503 = unhealthy DB/storage).
//   2. API errors: >= 5 HTTP 5xx responses in 15 min (Application Insights requests).
//   3. Ingest job failures: non-zero exit, retry limit or timeout on any ingest-* job (Container Apps system logs).
//   4. Database pressure: Cosmos vCore CPU >= 95 % for 1 h, or storage >= 80 %.
param location string
param tags object
param namePrefix string
@description('Email address that receives alerts. Empty = action group without receivers (alerts still show in the portal).')
param alertEmail string
param appInsightsName string
param logAnalyticsName string
param mongoClusterName string
param healthUrl string

resource appInsights 'Microsoft.Insights/components@2020-02-02' existing = {
  name: appInsightsName
}

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2025-02-01' existing = {
  name: logAnalyticsName
}

resource cluster 'Microsoft.DocumentDB/mongoClusters@2025-09-01' existing = {
  name: mongoClusterName
}

resource actionGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: 'ag-${namePrefix}'
  location: 'global'
  tags: tags
  properties: {
    groupShortName: 'parcelscrub'
    enabled: true
    emailReceivers: empty(alertEmail)
      ? []
      : [
          {
            name: 'owner'
            emailAddress: alertEmail
            useCommonAlertSchema: true
          }
        ]
  }
}

var actions = {
  actionGroups: [
    actionGroup.id
  ]
}

// ---- 1. Availability -------------------------------------------------------------------------------------------
var webTestName = 'webtest-health-${namePrefix}'
resource healthTest 'Microsoft.Insights/webtests@2022-06-15' = {
  name: webTestName
  location: location
  // Required hidden link so the test appears under Application Insights → Availability.
  tags: union(tags, { 'hidden-link:${appInsights.id}': 'Resource' })
  kind: 'standard'
  properties: {
    SyntheticMonitorId: webTestName
    Name: 'parcelscrub /api/health'
    Enabled: true
    Frequency: 300
    Timeout: 30
    Kind: 'standard'
    RetryEnabled: true
    Locations: [
      { Id: 'us-va-ash-azr' } // East US
      { Id: 'us-il-ch1-azr' } // North Central US
      { Id: 'us-ca-sjc-azr' } // West US
    ]
    Request: {
      RequestUrl: healthUrl
      HttpVerb: 'GET'
      ParseDependentRequests: false
    }
    ValidationRules: {
      ExpectedHttpStatusCode: 200
      SSLCheck: true
      SSLCertRemainingLifetimeCheck: 7
    }
  }
}

resource healthAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-site-down-${namePrefix}'
  location: 'global'
  tags: tags
  properties: {
    description: 'www.parcelscrub.com/api/health is failing from at least 2 of 3 regions (site down or database/storage unhealthy).'
    severity: 1
    enabled: true
    scopes: [
      healthTest.id
      appInsights.id
    ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
      webTestId: healthTest.id
      componentId: appInsights.id
      failedLocationCount: 2
    }
    actions: [
      { actionGroupId: actionGroup.id }
    ]
  }
}

// ---- 2. API 5xx --------------------------------------------------------------------------------------------------
resource api5xx 'Microsoft.Insights/scheduledQueryRules@2023-12-01' = {
  name: 'alert-api-5xx-${namePrefix}'
  location: location
  tags: tags
  properties: {
    displayName: 'parcelscrub API 5xx errors'
    description: 'Five or more HTTP 5xx responses from the Function App in 15 minutes.'
    severity: 2
    enabled: true
    scopes: [
      appInsights.id
    ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      allOf: [
        {
          query: 'requests | where toint(resultCode) >= 500 | summarize failures = count() by name'
          timeAggregation: 'Total'
          metricMeasureColumn: 'failures'
          operator: 'GreaterThanOrEqual'
          threshold: 5
          failingPeriods: {
            numberOfEvaluationPeriods: 1
            minFailingPeriodsToAlert: 1
          }
          dimensions: [
            { name: 'name', operator: 'Include', values: [ '*' ] }
          ]
        }
      ]
    }
    autoMitigate: true
    actions: actions
  }
}

// ---- 3. Ingest job failures ------------------------------------------------------------------------------------
resource jobFailed 'Microsoft.Insights/scheduledQueryRules@2023-12-01' = {
  name: 'alert-ingest-failed-${namePrefix}'
  location: location
  tags: tags
  properties: {
    displayName: 'parcelscrub ingest job failed'
    description: 'An ingest Container Apps Job execution exited non-zero, exhausted retries or hit its timeout.'
    severity: 2
    enabled: true
    scopes: [
      logAnalytics.id
    ]
    evaluationFrequency: 'PT15M'
    windowSize: 'PT15M'
    criteria: {
      allOf: [
        {
          query: 'ContainerAppSystemLogs_CL | where JobName_s startswith "ingest-" | where Reason_s in ("BackoffLimitExceeded", "DeadlineExceeded") or (Reason_s == "ProcessExited" and Type_s == "Warning") | summarize failures = count() by JobName_s'
          timeAggregation: 'Total'
          metricMeasureColumn: 'failures'
          operator: 'GreaterThan'
          threshold: 0
          failingPeriods: {
            numberOfEvaluationPeriods: 1
            minFailingPeriodsToAlert: 1
          }
          dimensions: [
            { name: 'JobName_s', operator: 'Include', values: [ '*' ] }
          ]
        }
      ]
    }
    autoMitigate: false
    actions: actions
  }
}

// ---- 4. Database pressure ------------------------------------------------------------------------------------------
resource dbCpu 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-db-cpu-${namePrefix}'
  location: 'global'
  tags: tags
  properties: {
    description: 'Cosmos vCore CPU averaged >= 95 % for an hour - queries will slow down or time out.'
    severity: 2
    enabled: true
    scopes: [
      cluster.id
    ]
    evaluationFrequency: 'PT15M'
    windowSize: 'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          criterionType: 'StaticThresholdCriterion'
          name: 'cpu'
          metricName: 'CpuPercent'
          metricNamespace: 'Microsoft.DocumentDB/mongoClusters'
          operator: 'GreaterThanOrEqual'
          threshold: 95
          timeAggregation: 'Average'
        }
      ]
    }
    actions: [
      { actionGroupId: actionGroup.id }
    ]
  }
}

resource dbStorage 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-db-storage-${namePrefix}'
  location: 'global'
  tags: tags
  properties: {
    description: 'Cosmos vCore storage >= 80 % used - grow the disk before writes fail.'
    severity: 2
    enabled: true
    scopes: [
      cluster.id
    ]
    evaluationFrequency: 'PT1H'
    windowSize: 'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          criterionType: 'StaticThresholdCriterion'
          name: 'storage'
          metricName: 'StoragePercent'
          metricNamespace: 'Microsoft.DocumentDB/mongoClusters'
          operator: 'GreaterThanOrEqual'
          threshold: 80
          timeAggregation: 'Maximum'
        }
      ]
    }
    actions: [
      { actionGroupId: actionGroup.id }
    ]
  }
}
