// Azure Communication Services + Email Service (data location United States).
// Sender: the customer-managed domain (alerts@parcelscrub.com) once its DNS records verify; until then the
// Azure-managed domain. ACS can only link a verified domain, so deploy.ps1 passes customDomainVerified.
// Clients authenticate with Entra ID (managed identity); access keys are disabled.
param tags object
param communicationServiceName string
param emailServiceName string
param customDomainName string = ''
param senderUsername string = 'alerts'
param senderDisplayName string = 'parcelscrub'
param customDomainVerified bool = false

var dataLocation = 'United States'
var useCustom = !empty(customDomainName)

resource emailService 'Microsoft.Communication/emailServices@2025-09-01' = {
  name: emailServiceName
  location: 'global'
  tags: tags
  properties: {
    dataLocation: dataLocation
  }
}

resource managedDomain 'Microsoft.Communication/emailServices/domains@2025-09-01' = {
  parent: emailService
  name: 'AzureManagedDomain'
  location: 'global'
  tags: tags
  properties: {
    domainManagement: 'AzureManaged'
    userEngagementTracking: 'Disabled'
  }
}

resource customDomain 'Microsoft.Communication/emailServices/domains@2025-09-01' = if (useCustom) {
  parent: emailService
  name: useCustom ? customDomainName : 'unused'
  location: 'global'
  tags: tags
  properties: {
    domainManagement: 'CustomerManaged'
    userEngagementTracking: 'Disabled'
  }
}

resource customSender 'Microsoft.Communication/emailServices/domains/senderUsernames@2025-09-01' = if (useCustom) {
  parent: customDomain
  name: senderUsername
  properties: {
    username: senderUsername
    displayName: senderDisplayName
  }
}

var sendFromCustom = useCustom && customDomainVerified

resource communicationService 'Microsoft.Communication/communicationServices@2025-09-01' = {
  name: communicationServiceName
  location: 'global'
  tags: tags
  properties: {
    dataLocation: dataLocation
    linkedDomains: sendFromCustom ? [managedDomain.id, customDomain.id] : [managedDomain.id]
    disableLocalAuth: true
  }
}

output communicationServiceName string = communicationService.name
output endpoint string = 'https://${communicationService.properties.hostName}'
output senderAddress string = sendFromCustom
  ? '${senderUsername}@${customDomainName}'
  : 'DoNotReply@${managedDomain.properties.mailFromSenderDomain}'
output customDomainId string = useCustom ? customDomain.id : ''
