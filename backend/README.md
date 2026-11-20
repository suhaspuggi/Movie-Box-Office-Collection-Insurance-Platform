# CineShield prototype quote API

The Node.js API provides authenticated Production quote estimation and private
quote records, plus a separate CineShield Box Office application and review
workflow.

## Run locally

Run the API and frontend in separate terminals:

```powershell
Set-Location backend
npm start
```

```powershell
Set-Location frontend
npm run dev
```

The Vite development server proxies `/api` requests to `http://127.0.0.1:4174`.
Set `PORT`, `HOST`, or `CINESHIELD_DATA_FILE` to change the API listener or the
JSON source file. JSON storage is the default for backwards-compatible local
development. To use MongoDB, set `CINESHIELD_STORAGE_MODE=mongodb` and
`MONGODB_URI` in `backend/.env`, for example
`mongodb://127.0.0.1:27017/cineshield`. The API connects before listening.

### Migrating JSON records

The migration is idempotent and never modifies `backend/data/records.json`.
Run it with the MongoDB URI configured:

```powershell
Set-Location backend
npm run migrate:json
npm run validate:migration
```

The source is mapped into `users`, `applications`, `quotes`,
`calculationConfigurations`, `policies`, `payments`, `invoices`,
`riskassessments`, `reviewerdecisions`, `auditevents`, `claims`, and
`evidences`. Each migrated document retains its source identifier in
`legacyId`; application payloads retain unknown fields and nested history.
Use `CINESHIELD_STORAGE_MODE=mongodb npm start` after validation.

## Historical film records

Historical film records are stored in MongoDB. `GET /api/historical-films`
lists records, and `GET /api/historical-films/:id` retrieves one record. Both
read endpoints are public. Public responses omit the internal `budgetSource`,
`revenueSource`, and `evidenceNotes` fields; verification statuses remain
visible. `POST /api/historical-films` creates a record and requires an
authenticated underwriter; unauthenticated customers and authenticated
non-reviewer accounts are rejected.

Required fields are `title`, `releaseYear`, `productionBudget`, and
`dataSource`. Optional fields include `language`, `genres`,
`productionCompany`, `director`, `eligibleRevenue`, `revenueCurrency`,
`revenuePeriodEnd`, `budgetSource`, `revenueSource`, and `evidenceNotes`.
`budgetCurrency` defaults to `INR`; verification statuses default to
`unverified`. Allowed data sources are `manual`, `public_source`, and
`synthetic`; allowed verification statuses are `unverified`, `verified`, and
`rejected`. Revenue marked `verified` requires `eligibleRevenue`,
`revenueCurrency`, and `revenueSource`; revenue marked `unverified` or
`rejected` does not. Missing revenue is not interpreted as zero.
`eligibleRevenue` means producer net revenue eligible under CineShield's
academic model, not gross box-office collection.

Example request body (illustrative only; not a real film record):

```json
{
  "title": "Example Film",
  "releaseYear": 2020,
  "language": "Hindi",
  "genres": ["Drama"],
  "productionCompany": "Example Productions",
  "director": "Example Director",
  "productionBudget": 10000000,
  "budgetCurrency": "INR",
  "budgetSource": "Verified budget reference",
  "budgetVerificationStatus": "verified",
  "eligibleRevenue": 12000000,
  "revenueCurrency": "INR",
  "revenueSource": "Verified eligible revenue reference",
  "revenueVerificationStatus": "verified",
  "dataSource": "manual"
}
```

List responses are currently unpaginated.

## Deterministic academic risk analysis

`POST /api/risk-analysis` is restricted to authenticated reviewers,
underwriters, and admins; customers and unauthenticated callers are rejected. It
accepts either a stored `historicalFilmId` or inline financial input. Stored
film responses are analyzed without returning source references or evidence
notes. Inline financial input must include a finite non-negative
`productionBudget`, `budgetCurrency`, a finite non-negative `eligibleRevenue`,
`revenueCurrency`, `revenueVerificationStatus: "verified"`, and a non-empty
`revenueSource`. Optional `language` and `genres` are used only for stored-film
comparisons. Currency strings are trimmed and compared case-insensitively;
currency conversion is never performed.

Example request using a stored film:

```json
{
  "historicalFilmId": "665f1a2b3c4d5e6f708192a3"
}
```

Example request using inline input:

```json
{
  "productionBudget": 10000000,
  "budgetCurrency": "INR",
  "eligibleRevenue": 7500000,
  "revenueCurrency": "INR",
  "revenueVerificationStatus": "verified",
  "revenueSource": "Authorized reviewer evidence reference"
}
```

Illustrative response shape:

```json
{
  "status": "analyzed",
  "reasons": [],
  "metrics": {
    "productionBudget": { "value": 10000000, "unit": "INR" },
    "eligibleRevenue": { "value": 7500000, "unit": "INR" },
    "revenueShortfall": { "value": 2500000, "unit": "INR" },
    "revenueToBudgetRatio": { "value": 0.75, "unit": "ratio" },
    "revenueShortfallRatio": { "value": 0.25, "unit": "ratio" },
    "revenuePerformancePercentage": { "value": 75, "unit": "percent" },
    "rounding": {
      "moneyDecimalPlaces": 2,
      "ratioDecimalPlaces": 6,
      "percentageDecimalPlaces": 2
    }
  },
  "classification": {
    "band": "moderate",
    "basis": "revenue_shortfall_ratio"
  },
  "comparisons": {
    "status": "not_requested",
    "comparableFilmCount": 0,
    "statistics": null
  }
}
```

The formulas are `eligibleRevenue / productionBudget`,
`max(productionBudget - eligibleRevenue, 0)`, shortfall divided by budget,
and revenue-to-budget ratio multiplied by 100. Amounts are rounded to two
decimal places, ratios to six, and percentages to two. Missing or unverified
revenue, missing sources/currencies, mismatched currencies, and a zero budget
return `insufficient_data`; ratios that cannot safely be calculated are null,
not zero or infinity.

Risk bands are configurable in `src/riskAnalysis.js` under
`ACADEMIC_RISK_BAND_CONFIG`: low is a shortfall ratio up to 0.20, moderate is
above 0.20 through 0.50, and high is above 0.50. These are illustrative
academic/demo thresholds, not actuarially validated underwriting criteria.
The classification has no numeric score and does not determine policy
eligibility. This risk-analysis engine does not calculate premiums or claim
payouts.

Stored-film comparisons use only verified eligible revenue with matching
currencies, the same language, and at least one shared genre; at least three
comparables are required. Results report only ratio range and median. They do
not adjust for release year, market size, production scale, or distribution
terms, so they are exploratory and may not be truly comparable. Inline analysis
does not query or compare other films. No historical records are generated.

## TMDB-assisted commercial risk assessment

The Box Office application collects optional director, up to two producer,
and up to three cast names. They are saved as optional fields on the existing
JSON application record; older records remain valid. The prior track-record
text is now optional and is not treated as retrieved or verified filmography.

The following read endpoints proxy TMDB through the backend and require an
authenticated reviewer, underwriter, or admin session:

- `GET /api/tmdb/movies/search?query=Kantara`
- `GET /api/tmdb/people/search?query=Rishab%20Shetty`
- `GET /api/tmdb/people/:personId/credits`
- `GET /api/tmdb/movies/:movieId`

Set `TMDB_ACCESS_TOKEN` in `backend/.env`. The token is sent only in the
backend's bearer-authenticated requests to TMDB; it is not returned to the
frontend. `backend/.gitignore` excludes `.env`. TMDB errors, invalid tokens,
rate limits, empty results, and missing fields are surfaced without exposing
the token. Empty or absent budget/revenue values are represented as `null`,
not zero.

When a reviewer opens the Risk Assessment tab for an application, the saved
application ID is sent automatically and the backend reloads that record as
the source of truth. The UI pre-populates TMDB people/company searches from
saved names; search matches remain unconfirmed until a reviewer explicitly
confirms them. It also runs an initial assessment from saved application data,
then reruns as confirmed matches or director experience status change. The
application record itself is always the insured movie; no TMDB title is
accepted as the current insured film. Director and producer history is selected
only from matching crew department/job credits; cast history uses cast credits. Credit dates and
retrieved movie release dates must both be valid calendar dates no later than
today before they are included. The frontend submits only the selected
application ID and reviewer-confirmed TMDB IDs to
`POST /api/risk-analysis`. The backend reloads the saved application and
validates that confirmed person names match its saved director/producer/cast
fields before fetching credits and movie details. Up to three recent distinct
released movie credits are retrieved per confirmed person. A confirmed comparable is
included in that factor only when its TMDB original-language code and at least
one TMDB genre match the saved application's language and genre.
Confirmed matches belong to the assessment request/response; they are not
silently inferred from applicant names. Search results remain unconfirmed until
the reviewer chooses a candidate, and multiple candidates are presented as
ambiguous until that choice is made.

Applications may optionally store `film.productionCompany`, separately from
`applicant.company`. TMDB movie details now preserve `productionCompanies`
with TMDB company IDs, names, origin-country codes, and logo paths. Authenticated
reviewer/underwriter/admin proxy endpoints also support company search and
company filmography:

- `GET /api/tmdb/companies/search?query=Hombale%20Films`
- `GET /api/tmdb/companies/:companyId/movies`

Company search uses TMDB `/search/company`; filmography uses `/discover/movie`
with `with_companies`, sorted by primary release date and bounded to release
dates through today. TMDB company credits/associations are metadata, not
verified evidence of financial performance.

Commercial assessment request:

```json
{
  "commercialRisk": {
    "applicationId": "BO-2026-EXAMPLE",
    "directorExperienceStatus": "UNKNOWN",
    "people": [
      {
        "role": "director",
        "name": "Example Director",
        "tmdbPersonId": 123,
        "confirmed": true
      }
    ],
    "comparableMovieIds": [456]
  }
}
```

The response includes `insuredFilm`, application-field completeness, and a
separate financial assessment derived only from the saved production budget,
accepted/verified eligible revenue, and associated evidence references.
Unverified declarations and TMDB financial fields do not become eligible
revenue. Historical TMDB film details are returned separately under
`tmdbData`; there is no `currentFilmTmdb` field or request parameter. A
client-supplied duplicate application object is rejected; it cannot override
the record loaded by application ID. The response includes the assessment
timestamp, assessment status, confidence and its components, reviewer-confirmed
match IDs, and saved application review flags for traceability.

The commercial assessment reports weighted factor scores, factor availability,
completeness, confidence, retrieved film details, and missing information for
manual review. With no valid weighted factors it returns
`assessmentStatus: "INSUFFICIENT_DATA"`, `riskScore: null`, and
`riskCategory: null`; it does not return the former neutral fallback score as
an assessment. The reviewer dashboard displays “Insufficient Data — Risk Not
Assessed” and does not show a risk-category badge. With available factors,
`assessmentStatus` is `"ASSESSED"` and the available factor weights are
normalized to produce a 0-100 score. Academic factor weights in
`COMMERCIAL_RISK_CONFIG` in `src/riskAnalysis.js` are:
comparables 30, director 25, producer 20, cast 15, budget/production 10, and
production-company history 10. Only available financial factors contribute;
their weights are normalized to 100%. The budget/production factor currently
has no validated numeric method and is excluded. The configured weights total
110. The score is a weighted mean of only factors with valid evidence; missing
factors are excluded from the denominator.

Director experience is a reviewer-confirmed `DEBUT`, `EXPERIENCED`, or
`UNKNOWN` status. Debut status does not add a negative score; the unavailable
director factor reduces factor-weight coverage and confidence while other
available factors remain eligible. The backend does not infer debut status
solely from missing TMDB credits. A claimed status that conflicts with returned
released credits is reported as `UNKNOWN` for reviewer confirmation.

For each historical movie, the assessment calculates a gross-to-budget ratio
only when gross and budget come from the same source record and both normalize
to INR. The configured metrics are India, overseas, and worldwide gross, each
with weight 1; available metric risk scores are averaged per movie and then
across unique movies in each factor. A ratio below 1 maps to 80 risk points,
below 2 to 55, and 2 or above to 30. Overall categories are low below 35,
moderate below 65, otherwise high. These formulas, weights, and thresholds
are illustrative academic assumptions, not actuarial methodology.

The CSV's source-native amount unit and the workbook's currency are not
documented. By default, the service uses an explicitly disclosed, unverified
project assumption that both datasets are INR; workbook `*_Cr` values are
converted from crore to rupees using a 10,000,000 multiplier, while CSV values
use a multiplier of 1. Zero and missing source values are unavailable. Dataset
records remain unverified. If a dataset currency other than INR is configured,
an exchange rate is required before values can be used in INR comparisons.
Conflicting source records are retained separately and excluded from
gross-to-budget comparisons rather than combined.

Historical performance evidence includes released films through 2025 by
default. Set `CINESHIELD_HISTORICAL_CUTOFF_YEAR` to another four-digit year to
change the latest eligible release year. This cutoff applies consistently to
person, production-company, comparable-film, and historical financial evidence;
it does not alter the current insured application.

TMDB does not provide currency for its budget/revenue fields. TMDB amounts
remain display-only unless an operator explicitly configures currency and an
INR conversion rate; revenue must additionally be explicitly mapped to an
India, overseas, or worldwide gross metric. TMDB-reported revenue is not
assumed to be eligible producer revenue, India net collection, verified
theatrical evidence, or profit. Confidence is discounted because the
financial sources are unverified and is reported separately from the risk
score. Confidence is the available factor-weight coverage multiplied by
financial coverage and the 0.6 unverified-source multiplier; the component
values are returned separately. It is zero when no factor is usable. Dataset
lookup and currency assumptions can be configured with
`CINESHIELD_DATASET_CURRENCY`, `CINESHIELD_DATASET_CURRENCY_STATUS`,
`CINESHIELD_DATASET_CURRENCY_VERIFIED`,
`CINESHIELD_CSV_AMOUNT_MULTIPLIER`,
`CINESHIELD_WORKBOOK_CRORE_MULTIPLIER`, and
`CINESHIELD_DATASET_CURRENCY_TO_INR_RATE`. Optional TMDB normalization uses
`CINESHIELD_TMDB_CURRENCY`, `CINESHIELD_TMDB_TO_INR_RATE`,
`CINESHIELD_TMDB_CONVERSION_DATE`,
`CINESHIELD_TMDB_CONVERSION_SOURCE`, and
`CINESHIELD_TMDB_REVENUE_METRIC`.

The result cannot approve or reject an application; an authorized
reviewer/underwriter decides.

The selected TMDB matches and analysis result are currently held in the
reviewer page state and are not written back as verified application evidence
or persisted as a risk-assessment history. The existing document/revenue
verification workflow remains independent.

The test `backend/test/tmdbService.test.js` exercises a “Kantara” movie search
through the backend TMDB service with a mocked provider response; it does not
require a live TMDB request.

## Coverage and rating configuration

`frontend/src/coverageData.js` contains the separate, versioned Production and
Box Office configurations. Production retains its plan/rating/terms workflow.
Box Office has its own terms version, required acknowledgement identifiers,
revenue categories, document checklist, academic planning deadlines and
review-status configuration. The nested `calculation` object is the versioned
source for existing Box Office reviewer arithmetic and deductible assumptions.
Its legacy premium values (8% base rate, 1.25 risk factor and a ₹30 crore
illustrative default limit) are not used by the risk-based premium engine.
All underwriting and calculation approval flags remain false; the Production
rating model is not reused for Box Office.

The reviewer Risk Assessment page also has a separate risk-based premium
illustration. `boxOfficeConfig.riskBasedPremium` in
`frontend/src/coverageData.js` holds the versioned INR revenue-threshold rate
(49%), insured-limit rate (20%), base-premium rate (5%), and category-based
risk-loading rates (0% low, 2% moderate, 4% high). These are configurable
academic business assumptions, not actuarially validated prices. The
`POST /api/underwriting/box-office/applications/:id/risk-premium` endpoint
accepts an empty JSON object only; budget, limits, rates, risk scores and
categories are read or calculated from server-side application and assessment
records.
`INSUFFICIENT_DATA`, missing or inconsistent saved results return a clear
conflict and do not produce or save a premium. A valid score/category pair
selects the configured risk-loading rate. The server calculates the threshold,
insured limit, base premium, risk-loading premium and total premium from the
saved production budget. Successful calculations are
appended to `riskBasedPremiumCalculations` with the saved risk snapshot,
configuration snapshot, formula breakdown, reviewer and timestamp. Identical
requests for the same assessment, budget and configuration reuse the existing
calculation; changed assessments or configuration versions preserve a new
history entry.
Commercial risk assessments are saved to each application’s `riskAssessments`
history by the risk-analysis route before their result is returned.
The former standalone `indicative-premium` endpoint returns `410 Gone`.
Combined calculation drafts require a previously saved assessment and reuse
that saved assessment; reviewers cannot supply a free-form base rate, risk
multiplier, score or category.

The Box Office product page reads its revenue categories, document checklist,
proposed benefits, plain-language terms, responsibilities, example values and
unresolved-term disclosures from this shared configuration. The example uses
fictional academic figures to demonstrate only the arithmetic difference
between a hypothetical benchmark and measured revenue; it deliberately does
not calculate a payable benefit.

The prototype estimate is calculated as:

```text
((requested equipment limit × equipment factor)
 + (requested extra-expense limit × extra-expense factor))
 × (production days / 30)
 × production-type factor
 × location factor
 × security factor
 × prior-loss factor
 × equipment-to-budget factor
 × each selected activity factor
```

The per-30-day equipment factor (1.2%) and extra-expense factor (0.6%), along
with all multipliers and review thresholds, are illustrative academic
assumptions only. They are not market rates, quotes, actuarially validated
values, or approved product parameters. The formula excludes taxes. Factors
only add risk loading or remain at baseline; no discount is offered.

Production quote submissions require a valid account, all seven explicit
acknowledgements for the current terms version and a unique submission UUID.
The application also requires a validated applicant name, email and phone;
equipment entries retain ownership/responsibility, declared value, optional
serial/inventory reference and optional item location/security details.
Saved records include the authenticated owner, quote reference, submitted
acknowledgement identifiers and server receipt timestamp, consent-time plan
and deductible snapshot, full rating snapshot, estimate and underwriting
flags. Existing records retain their saved snapshot if shared configuration
changes. Every submitted request remains `Submitted for Review`; no quote is
automatically approved and no policy is issued. Account passwords are
scrypt-hashed and session cookies are HttpOnly/SameSite; sessions are
in-memory and require sign-in again after an API restart.

CineShield Box Office uses a separate authenticated application workflow and extends the
existing version-1 JSON store with optional `boxOfficeApplications` and
`boxOfficeCalculationConfigurations` arrays. Existing `users` and Production
`quotes` records are preserved. Customer application/list/detail endpoints
enforce account ownership; consent IDs, terms version, submission idempotency,
numeric/date validation, document references, responses to reviewer requests,
withdrawal and release-change requests are checked by the server. Submitted
revenue is explicitly self-declared; forecasts and conditional figures are
not included in the self-declared contracted INR subtotal, foreign currency
is not converted, and no revenue is accepted or verified automatically.

The Box Office schedule shows 30-day document/premium dates as planning
reminders only, not insurance conditions. Budget/revenue gaps and release-date overlaps are
review prompts only, not eligibility or coverage decisions. Document
references are metadata, not uploaded files, and start unverified. Reviewer
status, document decisions, release-date decisions and customer changes are
auditable. Underwriting endpoints require a user record provisioned with
`role: "underwriter"` or
`role: "admin"` by an operator; public registration cannot assign roles.
Reviewers separately accept/reject each revenue entry and verify/revoke
verification, with a reason and reviewer identity recorded in history.
Accepted revenue is distinct from the applicant declaration; only explicitly
accepted and verified contracted receipts with unique agreement/evidence
references, supported references and the selected currency can enter reviewed
revenue arithmetic. The applicant's gross revenue or third-party shares are
never counted as eligible revenue.

The reviewer calculation-draft workflow selects a retained calculation
configuration snapshot and recalculates on the server. It records the
application and owner, configuration snapshot/version, currency, production
budget, calculated threshold and insured limit, base premium, risk loading,
benchmark and candidate loss inputs, the reviewed-revenue result, calculation
outputs, reviewer identity, reason and timestamp. The premium formula is
`budget × base rate + budget × risk-loading rate`; no deductible is included.
Drafts and reviewer status/decision history are append-only in the normal
workflow; changing later configuration values does not rewrite a saved
calculation. The customer application detail shows revenue acceptance and
verification separately and labels all calculations as drafts.

An application can be approved only after a reviewer has saved a valid risk
assessment and a premium calculation for the current application budget and
configuration. Approval records reviewer identity, decision, reason and
timestamp, then issues an inactive prototype policy record. The policy stores
a financial/configuration snapshot, release date, accepted revenue streams,
terms/exclusions and billing/claim rule status; later configuration changes
do not change that snapshot. Approval does not activate coverage, process
payment, or add installments or claim functionality.

Shortfall arithmetic requires an explicitly approved benchmark and verified
eligible revenue, and is labelled arithmetic only—not claim eligibility. The
hypothetical deductible/limit calculation additionally requires explicit
trigger, qualifying-loss and formula approvals plus a human-established
qualifying loss. Its output is always illustrative and keeps the claimed
amount, verified eligible loss and hypothetical amount separate; approved
payout remains null. The default configuration deliberately has no such
approvals, so it returns a not-configured or not-yet-eligible result rather
than a payout. There is no payment provider, policy issuance path, claims
settlement or claim payment flow. No Box Office limit or legally binding term
is inferred from Production.

This prototype has no email verification, password reset, production-grade
database, external insurer connection or production authentication hardening.
The JSON store is intended for a single local API process and academic data;
it does not provide multi-process locking or production-grade durability.
Documents are reference metadata, not uploaded or independently verified
files. Do not use it to collect real insurance applications or customer data.

## Customer dashboard

`GET /api/customer/dashboard` requires the existing authenticated session and
returns only the current account's Box Office applications, Production quotes,
recorded issued policies, claims, billing entries, evidence references, and
activity derived from saved timestamps and audit events. The dashboard totals
are derived from those returned records. Customers cannot supply an owner ID,
change reviewer decisions, or assign themselves privileged roles. The existing
HttpOnly session cookie is restored through `/api/auth/me`; signing out clears
that session.

The customer portal provides overview, applications and quotes, policy, claim,
billing, document, activity/notification, and profile sections. At present the
saved records do not include issued policies, configured billing, policy files,
or a document-download service, so their sections show honest empty states.
Claim submission is available only when an owned Box Office application has an
explicitly issued policy. It records a submitted claim for human review and
never records an approval, coverage decision, or payment. Evidence remains
reference metadata; no file upload is provided. Profile editing and password
changes are not supported. Payment integration is not configured, and the
dashboard does not claim that real money was collected.

## Reviewer portal

The reviewer portal is available at `/reviewer/box-office`; it uses the
existing session authentication and `reviewer`, `underwriter`, or `admin` role
checks. `/reviewer/login` uses the existing password verification and
HttpOnly session cookie through `POST /api/auth/reviewer-login`. Valid customer
credentials receive `Reviewer access required` and do not create a reviewer
session. Invalid credentials retain the regular authentication error. Reviewer
pages redirect unauthenticated visitors to the reviewer sign-in page, while
the API independently enforces the role.
`GET /api/reviewer/box-office/applications` returns active applications
awaiting review, and the application detail and decision endpoints require the
same role. Revenue can be accepted, rejected, verified after acceptance, or
marked as needing clarification. Clarification clears any previously accepted
or verified amount so it cannot remain in reviewed revenue calculations.
Application approve, reject, and clarification actions append reviewer ID,
reason, and timestamp to the application decision/audit history. Customers
continue to use owner-scoped application endpoints and cannot invoke reviewer
routes, including for their own records.

Public registration ignores requested role fields. A separate reviewer
registration route is available only for local development/testing when
`NODE_ENV=development`, `ENABLE_REVIEWER_REGISTRATION=true`, and a private
`REVIEWER_REGISTRATION_KEY` of at least 32 bytes are configured. It shares the
existing rate limit, password hashing, persistence, duplicate-email checks,
and HttpOnly session mechanism. The key is checked server-side and never
returned or stored with the account.

For local use, copy `backend/.env.example` to `backend/.env`, generate a unique
secret with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`,
and set:

```dotenv
ENABLE_REVIEWER_REGISTRATION=true
REVIEWER_REGISTRATION_KEY=<locally generated secret>
```

Keep the real `.env` private; `backend/.gitignore` excludes it. Do not share or
commit the key. Restart the backend after changing environment settings. Open
`/reviewer/login`, choose **Create reviewer account**, and submit the key and
account details. After creating the reviewer account, set
`ENABLE_REVIEWER_REGISTRATION=false` (or remove the key) and restart the
backend. The reviewer can continue signing in at `/reviewer/login`.

The route also fails closed outside development, if the flag is not exactly
`true`, or if the key is missing/too short. No reviewer account is created
automatically. Existing `underwriter` and `admin` roles remain supported for
backwards compatibility. This local convenience is not production-ready
identity management and there is no audited role-management interface.

An application approval is an academic review outcome only; it does not set up
an issued policy, process payment, or approve a claim. Rejections and
clarification requests update the customer-visible application status and
reason. No commercial coverage or binding underwriting authority is implied.
