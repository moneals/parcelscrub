// Key Vault (RBAC, soft delete + purge protection). Holds the Function App's Key Vault-referenced secrets.
// Secrets are SEEDED only when deploy.ps1 detects they are missing, so redeploys never overwrite a rotated
// REPORT-SIGNING-KEY or live Stripe keys. Stripe values are non-functional placeholders (never the dev test keys).
param location string
param tags object
param keyVaultName string
param seedReportSigningKey bool
param seedStripePlaceholders bool

@secure()
param reportSigningKey string

resource keyVault 'Microsoft.KeyVault/vaults@2024-11-01' = {
  name: keyVaultName
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    // Flex Consumption without VNet integration resolves Key Vault references over the public endpoint.
    publicNetworkAccess: 'Enabled'
    networkAcls: {
      defaultAction: 'Allow'
      bypass: 'AzureServices'
    }
  }
}

resource reportSigningKeySecret 'Microsoft.KeyVault/vaults/secrets@2024-11-01' = if (seedReportSigningKey) {
  parent: keyVault
  name: 'REPORT-SIGNING-KEY'
  properties: {
    value: reportSigningKey
    contentType: 'HMAC key for report download links (generated at deploy time)'
  }
}

resource stripeSecretKey 'Microsoft.KeyVault/vaults/secrets@2024-11-01' = if (seedStripePlaceholders) {
  parent: keyVault
  name: 'STRIPE-SECRET-KEY'
  properties: {
    value: 'REPLACE_ME_WITH_LIVE_STRIPE_SECRET_KEY'
    contentType: 'placeholder - set the live Stripe secret key'
  }
}

resource stripeWebhookSecret 'Microsoft.KeyVault/vaults/secrets@2024-11-01' = if (seedStripePlaceholders) {
  parent: keyVault
  name: 'STRIPE-WEBHOOK-SECRET'
  properties: {
    value: 'REPLACE_ME_WITH_LIVE_STRIPE_WEBHOOK_SECRET'
    contentType: 'placeholder - set the live Stripe webhook signing secret'
  }
}

output name string = keyVault.name
output id string = keyVault.id
