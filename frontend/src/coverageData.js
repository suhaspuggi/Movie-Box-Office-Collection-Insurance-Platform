const boxOfficeBaseRate = 0.08;
const defaultBoxOfficeInsuredLimitRupees = 300000000;
const maximumBoxOfficeInsuredLimitRupees = 1000000000;
const lowRiskMultiplier = 1;
const moderateRiskMultiplier = 1.25;
const highRiskMultiplier = 1.5;

export const deductibleConfig = {
  equipmentRupees: 10000,
  extraExpenseRupees: 10000,
};

export const termsVersion = "cineshield-academic-terms-v2";

export const requiredAcknowledgements = [
  {
    id: "terms_agreement",
    label:
      "I confirm that I have read and understood the terms and conditions, coverage limits, deductibles, exclusions and my responsibilities, and I agree to them for the purpose of submitting this quote application.",
  },
  {
    id: "coverage_review",
    label:
      "I have reviewed the coverage summary, limits, deductibles and exclusions.",
  },
  {
    id: "illustrative_estimate",
    label:
      "I understand that the displayed premium is an illustrative estimate and not an offer to bind insurance.",
  },
  {
    id: "information_accuracy",
    label:
      "I confirm that the information and declared equipment values I provide are accurate and complete to the best of my knowledge.",
  },
  {
    id: "underwriting_acceptance",
    label:
      "I understand that the quote is subject to eligibility checks, underwriting review and insurer acceptance.",
  },
  {
    id: "no_policy_or_claim_guarantee",
    label:
      "I understand that submitting a quote does not issue a policy or guarantee a claim payment.",
  },
  {
    id: "key_conditions",
    label:
      "I understand that only declared and accepted equipment, locations, security arrangements and the insured period may be considered.",
  },
];

export const boxOfficeConfig = {
  productName: "CineShield Box Office",
  tagline: "Total Film Revenue Protection",
  version: "box-office-academic-v1",
  calculation: {
    version: "box-office-calculation-academic-v2",
    status: "illustrative_only",
    currency: "INR",
    premium: {
      baseRate: boxOfficeBaseRate,
      riskFactor: moderateRiskMultiplier,
      defaultInsuredLimitRupees: defaultBoxOfficeInsuredLimitRupees,
      maximumInsuredLimitRupees: maximumBoxOfficeInsuredLimitRupees,
    },
    deductiblePercentage: 0.1,
    eligibleRevenueCategories: [
      "theatrical_distribution",
      "ott_streaming",
      "satellite_television",
      "music_audio",
      "overseas_distribution",
      "regional_dubbing_remake",
      "other_rights",
    ],
    approvals: {
      premiumMethodology: false,
      benchmark: false,
      coverageTrigger: false,
      qualifyingLoss: false,
      payoutFormula: false,
      revenueTreatment: false,
    },
  },
  riskBasedPremium: {
    version: "box-office-risk-premium-academic-v2",
    status: "illustrative_only",
    currency: "INR",
    revenueThresholdRate: 0.49,
    insuredLimitRate: 0.2,
    baseRate: 0.05,
    riskLoadingRates: {
      low: 0,
      moderate: 0.02,
      high: 0.04,
    },
    assumptions: [
      "The 49% threshold, 20% insured limit, 5% base premium rate and risk-loading rates are configurable academic assumptions, not actuarially validated pricing.",
      "Risk loading is selected from the existing saved risk assessment; the premium service does not rerun or alter that assessment.",
      "The calculation excludes taxes, fees, payment terms, and policy conditions.",
      "A calculated amount is not an approved premium, offer, binder, or policy.",
    ],
  },
  termsVersion: "box-office-draft-terms-v1",
  status: "academic_prototype",
  supportedCurrencies: ["INR", "USD", "GBP", "EUR", "AED"],
  revenueCategories: [
    "theatrical_distribution",
    "ott_streaming",
    "satellite_television",
    "music_audio",
    "overseas_distribution",
    "regional_dubbing_remake",
    "other_rights",
  ],
  revenueClassifications: ["contracted", "conditional", "forecast"],
  includedBenchmarkClassifications: ["contracted"],
  thresholdPercentage: 0.49,
  productPayoutCapRupees: null,
  budgetShareCapPercentage: 0.2,
  basePremiumRate: 0.05,
  illustrativeRiskFactors: {
    producerTrackRecord: null,
    financingCertainty: null,
    revenueContractReliability: null,
    revenueConcentration: null,
    releaseDateCertainty: null,
    documentationCompleteness: null,
  },
  deadlineRules: {
    documentDaysBeforeRelease: 30,
  },
  releaseConflictWindowDays: 14,
  materialBudgetChangePercentage: 10,
  payoutFormula: null,
  coverageTrigger: null,
  currencyConversionMethod: null,
  documentStates: [
    "not_submitted",
    "submitted",
    "under_review",
    "more_information_required",
    "verified",
    "rejected",
  ],
  requiredDocuments: [
    { id: "final_budget", label: "Final itemized film production budget", mandatory: true },
    { id: "producer_authority", label: "Producer / production-company legal and authorization documents", mandatory: true },
    { id: "rights_control", label: "Film ownership/control and revenue-rights evidence", mandatory: true },
    { id: "theatrical_distribution", label: "Signed theatrical distribution agreement", mandatory: true },
    { id: "release_confirmation", label: "Confirmed theatrical release-date evidence", mandatory: true },
    { id: "financing_records", label: "Relevant financing and supporting financial records", mandatory: true },
    { id: "other_licenses", label: "OTT, satellite, music, overseas and other applicable licensing agreements", mandatory: false },
    { id: "other_underwriting", label: "Other documents requested by underwriting", mandatory: false },
  ],
  applicationAcknowledgements: [
    {
      id: "box_office_terms_review",
      label: "I have read the Box Office draft terms, the product limitations and the required document checklist.",
    },
    {
      id: "box_office_information_accuracy",
      label: "I confirm that the information and revenue rights I declared are accurate and complete to the best of my knowledge.",
    },
    {
      id: "box_office_no_offer",
      label: "I understand this application or any indicative calculation does not guarantee an offer, policy issuance or claim payment.",
    },
  ],
  statuses: [
    "draft",
    "submitted",
    "document_review",
    "additional_information_required",
    "customer_response_received",
    "underwriting_review",
    "offer_prepared",
    "awaiting_customer_acceptance",
    "awaiting_payment",
    "approved_for_issuance",
    "policy_issued",
    "active",
    "declined",
    "withdrawn",
  ],
  claimStatuses: [
    "draft",
    "not_eligible",
    "eligible",
    "submitted",
    "under_review",
    "evidence_required",
    "policy_validation",
    "document_verification",
    "revenue_reconciliation",
    "coverage_review",
    "additional_information_required",
    "human_decision_pending",
    "approved",
    "payout_pending",
    "partially_approved",
    "declined",
    "paid",
  ],
  paymentProviderConfigured: false,
  billing: {
    premiumDueDaysAfterRelease: 14,
    defaultInstallmentCount: 2,
    maximumInstallmentCount: 12,
  },
  eligibilitySummary: [
    "Intended for a film producer, production company or rights-holder with a documented legal or financial interest in the film and its revenue rights.",
    "A future insurer would need to define eligible production stages, release territories, release formats, applicant authority and minimum evidence before accepting risk.",
    "This prototype records these details for human review; it does not determine eligibility or accept a risk.",
  ],
  proposedBenefits: [
    {
      title: "A defined shortfall framework",
      text: "A future policy could compare an agreed revenue benchmark with revenue measured under agreed definitions and dates. The benchmark, trigger and formula are not configured.",
    },
    {
      title: "Recognize expressly accepted revenue rights",
      text: "The underwriting process could consider theatrical and other contracted rights only when each source is expressly accepted in the issued policy.",
    },
    {
      title: "Structured evidence review",
      text: "A consistent schedule can record declared revenue, documents, release changes and review history for human assessment.",
    },
    {
      title: "Documented decisions",
      text: "A future approved process could record underwriting and claim reasons, evidence reviewed, limits and applicable wording for customer clarity.",
    },
  ],
  revenueStreamDefinitions: {
    theatrical_distribution: "Receipts reported by the film's theatrical distributor or exhibitors, subject to agreed territory, deductions, source records and dates.",
    ott_streaming: "Contracted streaming or video-on-demand license receipts. A platform guarantee, performance bonus and contingent amount may need different treatment.",
    satellite_television: "Contracted television broadcast rights or license receipts, subject to the actual contract and any conditions.",
    music_audio: "Contracted soundtrack, music publishing or audio-rights receipts attributable to the film, if expressly accepted.",
    overseas_distribution: "Contracted distribution rights outside the primary territory, subject to each market, currency and conversion rules.",
    regional_dubbing_remake: "Contracted dubbing, remake or adaptation rights, if expressly accepted and supported by an enforceable agreement.",
    other_rights: "Another specifically described film-related license or right, which would require separate review and explicit acceptance.",
  },
  proposedClaimSteps: [
    "Notify the insurer using the channel and deadline stated in the issued policy. No deadline or notice channel is configured in this prototype.",
    "Provide the policy reference, release details, affected territory and period, and a clear description of the reported shortfall.",
    "Submit source evidence such as distributor and exhibitor statements, settlement records, ticketing reports, bank remittances, contract terms, tax/reconciliation records and independent audit reports, as applicable.",
    "A claims reviewer would reconcile the reports against the accepted revenue sources, benchmark definition, measurement dates, limits, deductible and policy conditions.",
    "The reviewer may request clarification, corrections or an audit. The customer should retain evidence and respond through the agreed channel.",
    "An authorized decision-maker would issue a reasoned decision under the issued wording. This prototype does not assess or settle claims.",
  ],
  customerResponsibilities: [
    "Give accurate, complete information about the applicant's authority, rights, budget, financing, release plans and each revenue agreement.",
    "Distinguish contracted, conditional and forecast amounts; do not describe an unsigned or contingent amount as guaranteed.",
    "Keep signed contracts, amendments, distributor/exhibitor statements, settlements, bank records, tax reconciliations and audit materials.",
    "Tell the insurer about material changes to rights, financing, revenue terms, territory or release dates using the channel and timing set in the final policy.",
    "Follow only the security, reporting, record-retention and cooperation conditions stated in the issued wording.",
    "Submit truthful evidence and correct errors promptly. Any consequence would depend on the final wording and applicable law, with human assessment.",
  ],
  beforeYouApply: [
    "Confirm who owns or controls the film and who has authority to apply.",
    "Prepare the approved production budget, financing summary and prior release/revenue history.",
    "Collect signed theatrical distribution and other relevant revenue agreements; separate contracted, conditional and forecast income.",
    "Prepare a release plan by market, date, format and distributor; identify tentative dates clearly.",
    "Gather the documents in the application checklist and confirm that each reference points to evidence you can provide securely when requested.",
    "Understand that this prototype may create an active academic policy record after approval, but cannot quote, bind or issue real-world insurance, accept payment or decide a claim.",
  ],
  unresolvedTerms: [
    {
      term: "Coverage trigger and qualifying loss",
      meaning: "The event and revenue shortfall that would need to occur before a claim could be considered.",
      pending: "Define the trigger, causation, excluded or adjusted revenue, and treatment of cancelled, delayed or limited releases.",
      whyItMatters: "It determines whether a revenue shortfall is within the policy at all.",
      customerAction: "Before accepting any future offer, check the exact trigger, covered event and treatment of a postponed or cancelled release.",
      insurerAssessment: "A reviewer would compare the reported event and verified revenue against the trigger and conditions in the issued wording.",
      evidence: "Release evidence, accepted revenue contracts, dated statements, settlements and records for the stated measurement period.",
      ifNotMet: "If the defined trigger or required evidence is not met, a claim may not qualify under the final wording.",
    },
    {
      term: "Revenue benchmark and measurement method",
      meaning: "The reference amount compared with the revenue measured during an agreed period.",
      pending: "Choose an evidence-based benchmark, territories, dates, accounting basis, deductions and reconciliation sources.",
      whyItMatters: "Different benchmark assumptions or deductions can materially change any calculated shortfall.",
      customerAction: "Disclose the assumptions and source records used for projected and contracted revenue; ask which figures are actually accepted.",
      insurerAssessment: "The insurer would review how the benchmark was derived and apply the agreed calculation and measurement dates.",
      evidence: "Approved underwriting schedule, executed revenue agreements, budget/forecast support and final distributor or platform statements.",
      ifNotMet: "A benchmark that was not accepted or cannot be substantiated may not be used to establish a qualifying loss.",
    },
    {
      term: "Premium rate and risk factors",
      meaning: "How the price would be set for a particular film and risk.",
      pending: "Develop and validate actuarial rates, underwriting factors, taxes, fees and any adjustments.",
      whyItMatters: "The rate and factors determine the premium; a draft number is not an offer.",
      customerAction: "Provide accurate budget, financing, rights and release information and review any future premium breakdown before accepting.",
      insurerAssessment: "An authorized underwriter would apply a validated rating method and disclose applicable taxes and fees.",
      evidence: "Budget, financing records, signed contracts, applicant/rights details and other underwriting information requested.",
      ifNotMet: "Missing or inconsistent information may delay or prevent a considered offer; no price is available from this prototype.",
    },
    {
      term: "Insured limit and maximum benefit",
      meaning: "The most the policy could pay, if a claim qualifies.",
      pending: "Set and approve the applicable limit, any aggregate maximum and how each interacts with the loss calculation.",
      whyItMatters: "A limit caps liability and may differ from the production budget or declared revenue.",
      customerAction: "Check each limit and aggregate in the final schedule; do not infer one from a revenue declaration.",
      insurerAssessment: "The insurer would verify the selected and accepted limit against the policy schedule and claim calculation.",
      evidence: "Issued policy schedule, accepted underwriting terms and substantiated claim records.",
      ifNotMet: "Any otherwise eligible amount above an applicable limit would be treated only as the final wording states.",
    },
    {
      term: "Deductible, retention and waiting period",
      meaning: "Any amount or time that the customer must bear before cover could respond.",
      pending: "Decide whether each applies, how it is calculated and where it appears in the policy.",
      whyItMatters: "It can reduce or delay the amount considered after an otherwise qualifying loss.",
      customerAction: "Check the amount, calculation basis and whether any time period applies before accepting a future policy.",
      insurerAssessment: "A reviewer would apply only the deductible, retention or waiting period written in the issued wording.",
      evidence: "Issued policy schedule and dated, reconciled revenue records.",
      ifNotMet: "The customer may remain responsible for the stated amount or period; no such term is set in this prototype.",
    },
    {
      term: "Policy dates and measurement period",
      meaning: "When cover could begin/end and which revenue dates would be assessed.",
      pending: "Define commencement, expiry, measurement start/end, time zones and effect of release changes.",
      whyItMatters: "Revenue outside the agreed period may not be considered.",
      customerAction: "Confirm the start/end and measurement dates and report proposed release changes using the final process.",
      insurerAssessment: "The insurer would compare verified dated source records with the policy period and measurement window.",
      evidence: "Issued schedule, accepted release calendar, distributor records and dated settlement statements.",
      ifNotMet: "Revenue outside the defined dates may fall outside the calculation; this prototype has no insured period.",
    },
    {
      term: "Premium payment conditions",
      meaning: "The amount, method and time by which premium would need to be paid.",
      pending: "Set payment timing, method, taxes, any instalments and the effect of non-payment. No payment provider is connected.",
      whyItMatters: "The final wording must explain whether and when cover can begin and what non-payment means.",
      customerAction: "Use only an authorized payment method and confirm receipt under any future issued policy; do not pay through this prototype.",
      insurerAssessment: "An insurer would confirm the amount due and reconcile actual payment under stated payment terms.",
      evidence: "Authorized premium invoice and provider-confirmed payment record.",
      ifNotMet: "Any effect of non-payment must be defined by the approved wording and applicable law; no payment is accepted here.",
    },
    {
      term: "Claim notice and decision timelines",
      meaning: "When a claim must be reported and the expected assessment stages.",
      pending: "Set notice deadlines, required information, response expectations and any settlement service standards.",
      whyItMatters: "Timely notice and complete records can help preserve evidence and support a fair review.",
      customerAction: "Notify the insurer promptly using the channel and deadline in the issued policy and keep copies of submissions.",
      insurerAssessment: "A claims reviewer would verify notice, coverage conditions, source revenue and any applicable deadlines.",
      evidence: "Notice record, policy reference, event/release details, distributor/exhibitor reports, settlements and requested supporting material.",
      ifNotMet: "The effect of late notice or missing evidence must be stated in final terms; this prototype does not decide the consequence.",
    },
    {
      term: "Territories, currencies and eligible revenue sources",
      meaning: "Which markets, currencies and contracts could be considered.",
      pending: "Approve territories and revenue-source rules, including currency conversion and source-of-truth evidence.",
      whyItMatters: "An unaccepted territory, currency or source may not form part of the revenue calculation.",
      customerAction: "List every territory, currency, distributor and revenue contract; ask for written acceptance.",
      insurerAssessment: "An underwriter would decide which declared sources and markets are accepted and how conversion is evidenced.",
      evidence: "Executed territory-specific agreements, official statements and any agreed exchange-rate source.",
      ifNotMet: "An unlisted or unsupported source may be excluded from a future calculation; this prototype does not convert currency.",
    },
    {
      term: "Exclusions and policy conditions",
      meaning: "Situations or conduct that may restrict or prevent cover under the final wording.",
      pending: "Draft, review and approve clear exclusions, conditions, customer duties and proportionate remedies.",
      whyItMatters: "Exclusions and conditions define important boundaries of cover and customer obligations.",
      customerAction: "Read all exclusions and conditions before accepting an offer and disclose relevant facts fully.",
      insurerAssessment: "A human decision-maker would compare evidence with the exact issued wording and applicable law.",
      evidence: "Application statements, policy wording, contracts, release records, financial reports and records relevant to the event.",
      ifNotMet: "A claim may be restricted or not qualify only as permitted by the final wording and applicable law; no exclusion is approved here.",
    },
    {
      term: "Cancellation and renewal",
      meaning: "How a policy could end early or continue for another period.",
      pending: "Set who may cancel, notice, refunds, renewal decisions and the effect on claims, subject to applicable law.",
      whyItMatters: "Ending or renewing a policy can affect future protection and outstanding claims.",
      customerAction: "Review notice, refund and renewal terms and obtain confirmation of any change in writing.",
      insurerAssessment: "The insurer would apply the policy's stated rules and applicable law to the request and effective dates.",
      evidence: "Policy schedule, customer notice, payment record and insurer confirmation.",
      ifNotMet: "The policy could continue or end only as the approved wording and applicable law provide; no cancellation or renewal rule is set.",
    },
    {
      term: "Complaints, disputes and appeals",
      meaning: "How a customer could challenge a service or claim decision.",
      pending: "Define contacts, response stages, review independence, time limits and any available external escalation route.",
      whyItMatters: "Customers need a clear route to question a service or decision.",
      customerAction: "Keep the decision and supporting documents and use the complaint route stated in any future policy.",
      insurerAssessment: "A defined process should review the issue, evidence and reasons, including any independent escalation provided.",
      evidence: "Complaint summary, policy/claim reference, decision letter and documents relevant to the concern.",
      ifNotMet: "No complaint or appeal route is available in this prototype; a future product must publish one before offer.",
    },
  ],
  hypotheticalExample: {
    label: "Academic illustration only — not a quote, coverage decision or claim calculation",
    declaredRevenueRupees: 120000000,
    acceptedBenchmarkRupees: 150000000,
    measuredRevenueRupees: 110000000,
    note: "In a hypothetical future policy, the producer might declare ₹12 crore of projected revenue, while an insurer separately accepts a ₹15 crore benchmark and later measures ₹11 crore under agreed definitions. The arithmetic difference between that hypothetical benchmark and measured revenue is ₹4 crore. It is only a shortfall illustration—not a payable claim, benefit or promise. No payout is calculated because the trigger, limit, deductible and formula are not configured.",
  },
  coveredNotCoveredRows: [
    {
      scenario: "Theatrical distributor receipts",
      potentialTreatment: "Could be considered only if the specific territory, contract, reporting basis and source evidence are expressly accepted in an issued policy.",
    },
    {
      scenario: "OTT, satellite, music or other rights",
      potentialTreatment: "Not automatically included. Each stream would need separate review and express acceptance.",
    },
    {
      scenario: "Forecast or unsigned revenue",
      potentialTreatment: "Not verified contractual income in this prototype. It should not be treated as accepted or qualifying revenue.",
    },
    {
      scenario: "Unreported market, currency or release format",
      potentialTreatment: "May fall outside any future cover unless declared and expressly accepted in the issued wording.",
    },
    {
      scenario: "Delayed, cancelled or materially changed release",
      potentialTreatment: "Treatment is unknown until a policy defines the trigger, notice duties and change process. No automatic cover is implied.",
    },
    {
      scenario: "Unsupported, inconsistent or late revenue evidence",
      potentialTreatment: "Could require reconciliation or further review; any effect on a claim would depend on final wording and applicable law.",
    },
  ],
  terms: [
    {
      heading: "Prototype status and no offer",
      text: "CineShield Box Office is an academic prototype, not an available or approved insurance product. Submitting an application does not create cover, bind an insurer, guarantee an offer, or guarantee a claim payment.",
    },
    {
      heading: "Potential subject matter",
      text: "A future product might consider specified film revenue rights subject to insurer acceptance and final policy wording. The 49% revenue threshold, 20% insured limit and premium rates are configurable academic assumptions only. No revenue category, territory, collection definition, coverage trigger, payout formula, deductible, sublimit or maximum benefit is approved.",
    },
    {
      heading: "Eligibility and underwriting",
      text: "Eligibility is undecided. A human reviewer would need to assess the applicant's legal interest, production budget, financing, revenue agreements, release schedule, territory, supporting evidence, and any relevant changes. An application or screening flag is not an underwriting decision.",
    },
    {
      heading: "Revenue declarations and evidence",
      text: "Revenue entries are applicant declarations only. Contracted, conditional, and forecast figures are distinct; forecast and conditional figures are not included in the application's self-declared contracted INR subtotal. No amounts are verified or treated as qualifying collections. Currency conversion is not configured.",
    },
    {
      heading: "Documents and responsibilities",
      text: "The checklist identifies documents a reviewer may request. A reference entered in this prototype is not a file upload, receipt, verification, or acceptance. Applicants remain responsible for accurate, complete and current information and should notify the reviewer of material changes to rights, financing, revenue agreements, territory, or release dates.",
    },
    {
      heading: "Release and planning deadlines",
      text: "The displayed 30-day document and premium planning dates are prototype workflow reminders only. No insurance deadline, waiting period, insured period, cancellation rule, or premium-payment condition has been approved or configured.",
    },
    {
      heading: "Claims, exclusions and consequences",
      text: "No coverage trigger, claims assessment standard, exclusion set, settlement formula, or claims payment workflow is configured. Incorrect, incomplete, late, or unsupported information would require human review under any future approved terms and applicable law; this prototype does not determine fraud, eligibility, or claim outcomes.",
    },
    {
      heading: "Payment and policy status",
      text: "No payment provider is connected. Reviewer approval may create an active academic policy record with a frozen calculation snapshot, but it is not real-world insurance coverage. No payment is processed and claims remain subject to human review.",
    },
  ],
};

export const productionPotentialExclusions = [
  "Pre-existing damage",
  "Ordinary wear and tear or gradual deterioration",
  "Intentional or dishonest acts",
  "Mechanical or electrical breakdown unless expressly covered",
  "Unexplained disappearance or inventory discrepancies",
  "Undeclared or unaccepted equipment",
  "Loss outside accepted locations or insured periods",
  "Unauthorized use or lending",
  "Failure to follow required security conditions",
  "Delays or cancellations without an insured trigger, lost revenue and ordinary production costs",
  "Theft, weather events or cast absence unless expressly covered",
];

export const productionExtraExpenseTerms = {
  waitingPeriodDays: null,
  sublimits: [],
};

export const ratingConfig = {
  version: "academic-prototype-v1",
  description:
    "Illustrative academic assumptions only. These factors are not market rates and have not been actuarially or commercially validated.",
  baseRatesPer30Days: {
    equipmentLimit: 0.012,
    extraExpenseLimit: 0.006,
  },
  productionTypeFactors: {
    feature_film: 1.05,
    television: 1,
    commercial: 1,
    documentary: 1.05,
    music_video: 1.05,
    other: 1.1,
  },
  locationFactors: {
    controlled_studio: 1,
    standard_location: 1.05,
    remote_location: 1.2,
    high_exposure_location: 1.35,
  },
  securityFactors: {
    documented_controls: 1,
    limited_controls: 1.15,
  },
  lossHistoryFactors: {
    none: 1,
    previous_claims: 1.15,
    pending_claims: 1.2,
    prefer_not_to_say: 1.05,
  },
  activityFactors: {
    standard_filming: 1,
    night_filming: 1.1,
    stunts: 1.3,
    special_effects: 1.25,
    water_filming: 1.2,
    remote_filming: 1.2,
    aerial_filming: 1.3,
  },
  reviewRules: {
    equipmentItemRupees: 1000000,
    equipmentBudgetRatio: 0.6,
    longDurationDays: 90,
    activities: ["stunts", "special_effects", "water_filming", "aerial_filming"],
    locations: ["remote_location", "high_exposure_location"],
    lossHistories: ["previous_claims", "pending_claims"],
    securityLevels: ["limited_controls"],
  },
};

export const productionPlans = [
  {
    slug: "production-basic",
    name: "CineShield Production Basic",
    tier: "Basic",
    description:
      "An illustrative entry level for productions with a modest declared equipment schedule.",
    intendedProfile:
      "Smaller productions with declared eligible equipment and additional-expense needs within the Basic configured limits.",
    equipmentLimitRupees: 1000000,
    extraExpenseLimitRupees: 200000,
    highlights: [
      "Scheduled eligible equipment for covered accidental physical loss or damage",
      "Eligible extra expenses only after a covered production interruption",
      "Limits, exclusions, deductibles and acceptance are subject to underwriting",
    ],
  },
  {
    slug: "production-plus",
    name: "CineShield Production Plus",
    tier: "Plus",
    description:
      "Higher illustrative maximum limits for eligible equipment and interruption-related extra expenses.",
    intendedProfile:
      "Productions with declared eligible equipment and additional-expense needs within the Plus configured limits.",
    equipmentLimitRupees: 5000000,
    extraExpenseLimitRupees: 1000000,
    highlights: [
      "Scheduled eligible equipment for covered accidental physical loss or damage",
      "Eligible extra expenses only after a covered production interruption",
      "Higher limits do not automatically broaden covered risks",
    ],
  },
  {
    slug: "production-max",
    name: "CineShield Production Max",
    tier: "Max",
    description:
      "The highest illustrative limits in this prototype, subject to declared values and underwriting approval.",
    intendedProfile:
      "Productions with declared eligible equipment and additional-expense needs within the Max configured limits.",
    equipmentLimitRupees: 20000000,
    extraExpenseLimitRupees: 2500000,
    highlights: [
      "Scheduled eligible equipment for covered accidental physical loss or damage",
      "Eligible extra expenses only after a covered production interruption",
      "Final eligibility and terms require insurer review and approval",
    ],
  },
];

export function getProductionPlan(slug) {
  return productionPlans.find((plan) => plan.slug === slug);
}

export function formatINR(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}
