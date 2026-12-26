/** Static marketing/reference copy (not API data). */

export const ALERT_TRIGGERS = [
  { event: 'New DOB or ECB violation', source: 'DOB Violations / DOB ECB Violations', example: 'ECB 35912345X issued 2026-11-18' },
  { event: 'Stop Work or Vacate order', source: 'DOB / HPD Order to Repair/Vacate', example: 'Partial SWO 2026-10-14' },
  { event: 'Hearing result or penalty change', source: 'OATH Hearings Division', example: 'Default — $10,000' },
  { event: 'Permit issued / expired', source: 'DOB NOW: Build Approved Permits', example: 'B00•••••-I1 issued' },
  { event: 'Local Law deadline in 60 / 30 days', source: 'FISP, LL126, LL152, LL97', example: 'FISP 10B due 2028-02-21' },
  { event: 'New HPD Class C violation', source: 'HPD Violations', example: 'No heat / hot water' },
] as const;

export const DEV_ENDPOINTS = [
  { method: 'GET', path: '/api/v1/buildings/{bin}', returns: 'Profile + risk summary' },
  { method: 'GET', path: '/api/v1/buildings/{bin}/violations', returns: 'Paged DOB / ECB / HPD violations' },
  { method: 'GET', path: '/api/v1/buildings/{bin}/permits', returns: 'Paged permits & jobs' },
  { method: 'GET', path: '/api/v1/buildings/{bin}/local-laws', returns: 'LL11 / LL126 / LL152 / LL97 status' },
  { method: 'GET', path: '/api/v1/search?q=', returns: 'Address / BIN / BBL lookup' },
  { method: 'GET', path: '/api/v1/issues/{violationId}', returns: 'Violation detail + plain-English code' },
  { method: 'GET', path: '/api/v1/usage', returns: 'Current-period usage for your key' },
] as const;

export type LegalDoc = 'terms' | 'privacy' | 'data-sources';

export interface LegalSection {
  heading: string;
  body: string;
}

export const LEGAL_DOCS: Record<LegalDoc, { title: string; updated: string; intro: string; sections: LegalSection[] }> = {
  terms: {
    title: 'Terms of Service',
    updated: '2026-12-05',
    intro:
      'These terms govern your use of parcelscrub (parcelscrub.com, "we", "us"), including free building and violation pages, paid dossiers, Watchdog subscriptions and the developer API (directly or through API marketplaces such as RapidAPI). By using the service you agree to them.',
    sections: [
      {
        heading: 'Informational service — not legal, title or engineering advice',
        body: 'parcelscrub summarizes public records published by New York City agencies. It is not a title search, title insurance, survey, inspection, legal opinion, engineering assessment or guarantee of a property’s condition or compliance. Agency data can be incomplete, delayed or wrong, and our normalization and plain-English summaries may contain errors. Verify every open item with the issuing agency (DOB, OATH/ECB, HPD) and qualified professionals before you rely on it for a purchase, financing, filing or legal decision.',
      },
      {
        heading: 'Purchases and refunds',
        body: 'Dossiers are delivered digitally and priced as shown at checkout; sales tax is calculated by Stripe. If a dossier fails to generate or is materially incomplete because of a fault on our side, we refund it in full — email support@parcelscrub.com within 30 days. Download links expire after 30 days and can be re-sent to the purchase email.',
      },
      {
        heading: 'Subscriptions',
        body: 'Watchdog and developer API plans renew monthly until cancelled. Cancel any time in the Stripe Customer Portal linked from every receipt and alert email; access continues until the end of the paid period. Trials added at checkout convert to paid plans unless cancelled before the trial ends. We may change plan prices with at least 30 days’ notice by email; changes apply from your next renewal.',
      },
      {
        heading: 'Developer API',
        body: 'API keys are personal to the subscribing account; keep them secret and rotate them if exposed. Plan quotas and rate limits apply; requests over a limit are rejected, not billed. Subscriptions bought through an API marketplace (such as RapidAPI) are billed and governed by that marketplace, and these terms apply to your use of the data. You may build applications on the API, but you may not resell or redistribute the API itself or bulk data extracted from it as a competing data feed.',
      },
      {
        heading: 'Acceptable use',
        body: 'Do not scrape the site at a rate that degrades it, circumvent quotas or access controls, resell raw dossier contents, or use personal information from records for harassment, stalking, discrimination, tenant screening or any purpose regulated by the Fair Credit Reporting Act or prohibited by the Fair Housing Act or New York law. We may suspend accounts or keys that violate these terms.',
      },
      {
        heading: 'Third-party content',
        body: 'Aerial imagery is © City of New York (NYC Office of Technology and Innovation), used under CC BY 4.0. Street View is provided by Google and subject to Google’s terms. Payments are processed by Stripe. These providers are not responsible for parcelscrub, and we are not responsible for their services.',
      },
      {
        heading: 'Disclaimer of warranties',
        body: 'The service and all data are provided "as is" and "as available", without warranties of any kind, express or implied, including accuracy, completeness, timeliness, merchantability, fitness for a particular purpose and non-infringement. We do not warrant that the service will be uninterrupted or error-free.',
      },
      {
        heading: 'Limitation of liability',
        body: 'To the fullest extent permitted by law, parcelscrub will not be liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, deals, penalties, fines or financing, arising from your use of the service or reliance on its data. Our total liability for any claim is limited to the amount you paid us in the 12 months before the claim.',
      },
      {
        heading: 'Termination and changes',
        body: 'You may stop using the service at any time. We may modify or discontinue features, or update these terms; material changes are announced on this page with a new "last updated" date and, for paying customers, by email. Continued use after a change means you accept it.',
      },
      {
        heading: 'Governing law and contact',
        body: 'These terms are governed by the laws of the State of New York, without regard to conflict-of-laws rules, and disputes will be heard in the state or federal courts located in New York County, New York. Questions: support@parcelscrub.com.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    updated: '2026-12-26',
    intro:
      'We collect the minimum needed to deliver reports, alerts and API access, plus aggregate site analytics. We do not sell or share your personal information for advertising, and the site uses no advertising trackers.',
    sections: [
      {
        heading: 'What we collect',
        body: 'Email address (dossier delivery, Watchdog alerts, receipts); purchase and subscription records from Stripe (we never see full card numbers); the buildings (BINs) you choose to monitor; API keys (stored only as one-way hashes) and per-key usage counts; and standard server logs — IP address, user agent, requested URL and timestamps — kept for security and troubleshooting; and site usage analytics — pages viewed, clicks, scrolling and mouse movement, device and browser type, approximate location and referring site — collected by Google Analytics and Microsoft Clarity. Clarity masks text you type into forms.',
      },
      {
        heading: 'How we use it',
        body: 'To deliver dossiers and alerts you requested (alerts require double opt-in), process payments and refunds, enforce API quotas, prevent abuse, keep the service running, and understand how the site is used so we can improve it. We do not use your data for profiling or advertising.',
      },
      {
        heading: 'Service providers',
        body: 'Stripe (payments and billing portal), Microsoft Azure (hosting, database, file storage and email delivery, United States), Cloudflare (content delivery and security), Google Analytics and Microsoft Clarity (site usage analytics), and — only when you click "Street view" — Google Maps. API marketplace subscribers’ billing is handled by the marketplace (for example RapidAPI). Each provider processes data under its own privacy terms and only for the services it provides to us.',
      },
      {
        heading: 'Cookies',
        body: 'parcelscrub sets no advertising cookies. Google Analytics and Microsoft Clarity set first-party analytics cookies to measure site usage; you can block them in your browser settings or with Google’s opt-out add-on (tools.google.com/dlpage/gaoptout). Stripe Checkout and Google Street View, when you use them, may set their own cookies on their domains.',
      },
      {
        heading: 'Retention',
        body: 'Dossier download links expire after 30 days; generated files are deleted on a rolling basis. Watchdog data is kept while your subscription is active and deleted after cancellation unless needed for billing records. Purchase records are kept as long as tax and accounting law requires. Server logs are kept for up to 30 days.',
      },
      {
        heading: 'Personal names in public data',
        body: 'Building records published by NYC can include names of owners, respondents and license holders. Individual names are masked on free pages and appear only in purchased dossiers. To request a correction or suppression, email privacy@parcelscrub.com.',
      },
      {
        heading: 'Your rights and choices',
        body: 'Every alert email has a one-click unsubscribe link. You can ask us to access, correct, export or delete your personal information — including under the CCPA/CPRA and other U.S. state privacy laws — by emailing privacy@parcelscrub.com; we respond within 30 days and will not discriminate against you for exercising these rights.',
      },
      {
        heading: 'Security and children',
        body: 'Data is encrypted in transit (TLS) and at rest; production systems use managed identities instead of stored passwords, and payment data stays with Stripe. The service is not directed to children under 13, and we do not knowingly collect their information.',
      },
      {
        heading: 'Changes',
        body: 'We will post any update here with a new "last updated" date and email paying customers about material changes.',
      },
    ],
  },
  'data-sources': {
    title: 'Data Sources & Disclaimer',
    updated: '2026-12-05',
    intro:
      'Building records come from NYC Open Data and other public City of New York sources, refreshed hourly (reference datasets nightly). Records are provided as-is, may lag or differ from agency systems, and are not legal advice — confirm open items with DOB, OATH and HPD before closing.',
    sections: [
      {
        heading: 'Imagery and maps',
        body: 'Building aerial thumbnails use NYC 2024 orthoimagery © City of New York (NYC Office of Technology and Innovation), licensed CC BY 4.0; building outlines come from NYC BUILDING footprints. Street View panoramas are provided by Google on request.',
      },
      {
        heading: 'Local Law 97 estimates',
        body: 'Covered-building status comes from the NYC DOB LL97 Covered Buildings List. Emission-limit estimates use the 2024–2029 statutory limits for the building’s primary occupancy group and published energy data; they are estimates, not official DOB determinations.',
      },
      {
        heading: 'Personal names',
        body: 'Individual owner and respondent names are masked on free pages and shown only in purchased dossiers. Request a correction at privacy@parcelscrub.com.',
      },
    ],
  },
};

export const DATA_SOURCES = [
  { name: 'BUILDING footprints (canonical BIN list)', id: '5zhs-2jue' },
  { name: 'PLUTO (lot, zoning, building class)', id: '64uk-42ks' },
  { name: 'AddressPoint (PAD)', id: 'uf93-f8nk' },
  { name: 'LPC Individual Landmark & Historic District Building Database', id: 'gpmc-yuvp' },
  { name: 'DOB Violations', id: '3h2n-5cm9' },
  { name: 'DOB ECB Violations', id: '6bgk-3dad' },
  { name: 'DOB Safety Violations', id: '855j-jady' },
  { name: 'OATH Hearings Division Case Status (DOB)', id: 'jz4z-kudi' },
  { name: 'HPD Housing Maintenance Code Violations', id: 'wvxf-dwi5' },
  { name: 'HPD Order to Repair/Vacate Orders', id: 'tb8q-a3ar' },
  { name: 'HPD Complaints and Problems', id: 'ygpa-z7cr' },
  { name: 'DOB Job Application Filings (BIS)', id: 'ic3t-wcy2' },
  { name: 'DOB Permit Issuance (BIS)', id: 'ipu4-2q9a' },
  { name: 'DOB NOW: Build – Job Application Filings', id: 'w9ak-ipjd' },
  { name: 'DOB NOW: Build – Approved Permits', id: 'rbx6-tga4' },
  { name: 'DOB NOW: Limited Alteration Applications', id: 'xxbr-ypig' },
  { name: 'DOB NOW: Electrical Permit Applications', id: 'dm9a-ab7w' },
  { name: 'DOB Complaints Received', id: 'eabe-havv' },
  { name: '311 Service Requests 2020–Present', id: 'erm2-nwe9' },
  { name: '311 Service Requests 2010–2019', id: '76ig-c548' },
  { name: 'DOB Certificate of Occupancy (BIS)', id: 'bs8b-p36w' },
  { name: 'DOB NOW: Certificate of Occupancy', id: 'pkdm-hqz6' },
  { name: 'DOB NOW: Safety – Facades Compliance Filings (LL11/FISP)', id: 'xubg-57si' },
  { name: 'DOB NOW: Safety – Parking Structure Compliance Filings (LL126)', id: '9ycp-w8r6' },
  { name: 'LL84 Energy & Water Benchmarking 2022–Present', id: '5zyy-y8am' },
] as const;
