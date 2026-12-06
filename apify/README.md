# NYC Building Violations, Permits & Local Law Scraper

Look up any New York City building by **street address, BIN, BBL or violation number** and get a clean, normalized JSON record of its compliance risk, with no scrapers to maintain for DOB BIS, DOB NOW, OATH/ECB or HPD.

Powered by [parcelscrub](https://www.parcelscrub.com), which ingests NYC Open Data **hourly**.

## What you get per building

| Field | Description |
|---|---|
| `bin`, `bbl`, `address`, `borough` | Canonical building identity |
| `openDobViolations` | Open DOB violations |
| `unresolvedEcb`, `ecbUnpaidUsd` | OATH/ECB summonses awaiting hearing or certification, and the unpaid penalty balance |
| `openPermits` | BIS + DOB NOW permits/jobs not yet signed off |
| `openHpd`, `hpdClassC` | Open HPD violations (and immediately hazardous Class C) |
| `stopWorkOrder`, `vacateOrder` | Active Stop Work / vacate orders |
| `localLaws` | Local Law 11 (FISP), 126, 152 and 97 status |
| `titleAlert` | One-line risk headline used for closings and refinancing |
| `violations`, `permits` | Optional full record lists (violation numbers, codes, penalties, hearing dates, job numbers, sign-off status) |
| `url` | The building's page on parcelscrub.com |

## Input

```json
{
  "queries": ["350 5th Ave, Manhattan", "1002677", "1-00835-0041"],
  "includeViolations": true,
  "openOnly": true,
  "includePermits": false,
  "maxRecordsPerList": 100
}
```

Each matched query returns one dataset item. Queries that match no building are **not** added to the dataset (and not charged); they are listed with the reason in the run's key-value store record `UNMATCHED`, so you can reconcile your list.

## Pricing

Pay per result: **$0.01 per building returned** (one dataset item, including its violations and permits if you ask for them), plus Apify's small per-run start fee. Unmatched queries are free. Set a maximum charge per run in the run options to cap spending.

## Use cases

- **Pre-closing / title due diligence:** flag open violations, unpaid ECB penalties and open permits before a sale or refinance.
- **Portfolio monitoring:** run on a schedule over your BIN list and diff the results.
- **PropTech and AI agents:** enrich listings or answer "is this building in trouble?" with structured data.

## Notes

- Data comes from public NYC agency records and can lag agency systems. It is not legal advice; confirm open items with DOB, OATH and HPD.
- Individual owner and respondent names are not included.
- Prefer a REST API? The same data is available as a [developer API](https://www.parcelscrub.com/developers).
