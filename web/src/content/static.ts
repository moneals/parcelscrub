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
    updated: '2026-12-04',
    intro:
      'These terms govern your use of parcelscrub, including free building pages, paid dossiers, Watchdog subscriptions and the developer API.',
    sections: [
      {
        heading: 'Informational service',
        body: 'parcelscrub summarizes public records. It is not a title search, survey, legal opinion or guarantee of a property’s condition. Verify open items with the issuing agency before closing.',
      },
      {
        heading: 'Purchases and refunds',
        body: 'Dossiers are delivered digitally and priced as shown at checkout (sales tax calculated by Stripe). If a report fails to generate, we refund in full. Download links expire after 30 days and can be re-sent to the purchase email.',
      },
      {
        heading: 'Subscriptions',
        body: 'Watchdog and developer API plans renew monthly until cancelled in the Stripe Customer Portal. Trials added at checkout convert to paid plans unless cancelled before the trial ends.',
      },
      {
        heading: 'Acceptable use',
        body: 'Do not resell raw dossier contents, circumvent API quotas, or use personal information from dossiers for harassment, discrimination or any purpose prohibited by the Fair Housing Act or FCRA.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    updated: '2026-12-04',
    intro: 'We collect the minimum needed to deliver reports, alerts and API access.',
    sections: [
      { heading: 'What we collect', body: 'Your email address, purchase records (via Stripe), watched BINs, and API usage counts. We never see full card numbers.' },
      { heading: 'How we use it', body: 'To deliver dossiers, send alerts you opted into (double opt-in), process billing, and enforce API quotas.' },
      { heading: 'Personal names in public data', body: 'Individual owner and respondent names are masked on free pages and appear only in purchased dossiers.' },
      { heading: 'Your choices', body: 'Every alert email contains a one-click unsubscribe link. Email privacy@parcelscrub.com to access or delete your data.' },
    ],
  },
  'data-sources': {
    title: 'Data Sources & Disclaimer',
    updated: '2026-12-04',
    intro:
      'Public records from NYC Open Data as of 2026-12-04; not legal advice. Records are provided as-is and may lag city systems — confirm open items with DOB, OATH and HPD before closing.',
    sections: [
      {
        heading: 'Personal names',
        body: 'Individual owner and respondent names are masked on free pages and shown only in purchased dossiers. Request a correction at privacy@parcelscrub.com.',
      },
    ],
  },
};

export const DATA_SOURCES = [
  { name: 'DOB Violations', id: '3h2n-5cm9' },
  { name: 'DOB ECB Violations', id: '6bgk-3dad' },
  { name: 'OATH Hearings Division Case Status', id: 'jz4z-kudi' },
  { name: 'HPD Housing Maintenance Code Violations', id: 'wvxf-dwi5' },
  { name: 'DOB NOW: Build – Approved Permits', id: 'rbx6-tga4' },
  { name: 'DOB NOW: Safety – Facades Compliance Filings', id: 'xubg-57si' },
  { name: 'PLUTO', id: '64uk-42ks' },
] as const;
