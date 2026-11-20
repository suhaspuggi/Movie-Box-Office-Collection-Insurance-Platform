import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  appendAuditEvent,
  assessApplicationReviewFlags,
  calculateIndicativePremium,
  calculateConfiguredIndicativePremium,
  calculateProducerNetRevenue,
  calculateVerifiedEligibleRevenue,
  calculateRevenueShortfall,
  calculateIllustrativePayout,
  calculateClaimPayout,
  canIssuePolicy,
  classifyReleaseDateChange,
  createBillingSchedule,
  findReleaseConflicts,
  getApplicationDeadlines,
  getClaimEligibility,
  getClaimEligibilityDate,
  findDuplicateRevenueEvidence,
  isUnderwriter,
  reviewBoxOfficeRevenueEntry,
  validateBoxOfficeApplication,
} from "../src/boxOfficeModel.js";
import { boxOfficeConfig } from "../../frontend/src/coverageData.js";

function applicationInput(overrides = {}) {
  return {
    submissionId: randomUUID(),
    termsVersion: boxOfficeConfig.termsVersion,
    acknowledgements: boxOfficeConfig.applicationAcknowledgements.map(({ id }) => id),
    applicant: {
      name: "Asha Producer",
      email: "asha@example.test",
      phone: "+91 98765 43210",
      company: "Example Films",
      role: "Producer",
    },
    film: {
      title: "North Star",
      type: "Feature film",
      genre: "Drama",
      language: "Hindi",
      productionCompany: "Example Pictures",
      territory: "India",
      productionBudgetRupees: 10000000,
      productionStatus: "Post-production",
      ownershipInterest: "Applicant controls the declared film rights.",
      financingSummary: "Production financed by disclosed sources.",
      priorFilmHistory: "One prior release; records available for review.",
    },
    release: {
      theatricalDate: "2099-06-15",
      dateCertainty: "confirmed",
      distributor: "Example Distribution",
      evidenceReference: "",
      schedule: [],
    },
    collectionHistory: "Prior release information summarized for review.",
    revenueStreams: [
      {
        category: "theatrical_distribution",
        classification: "contracted",
        currency: "INR",
        grossAmount: 8000000,
        producerShareAmount: 6000000,
        deductionsAmount: 500000,
        agreementReference: "AGREEMENT-001",
        counterparty: "Example Distribution",
        territory: "India",
        evidenceReference: "internal agreement index 1",
      },
    ],
    documentReferences: [],
    ...overrides,
  };
}

test("Box Office validates revenue rights and keeps declarations unverified", () => {
  const result = validateBoxOfficeApplication(applicationInput());
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.revenueStreams[0].declaredNetProducerRevenue, 5500000);
  assert.equal(result.value.selfDeclaredContractedNetRevenueRupees, 5500000);
  assert.equal(result.value.verifiedEligibleRevenueRupees, null);
  assert.equal(result.value.revenueStreams[0].acceptanceStatus, "pending_human_review");
  assert.equal(result.value.revenueStreams[0].verificationStatus, "not_verified");
  assert.equal(result.value.revenueStreams[0].reviewerEligibility, "pending_human_verification");
});

test("Box Office accepts optional key-person names without requiring a manual filmography", () => {
  const input = applicationInput({
    film: {
      ...applicationInput().film,
      directorName: "Rishab Shetty",
      producerNames: ["Vijay Kiragandur"],
      castNames: ["Rishab Shetty", "Sapthami Gowda"],
      priorFilmHistory: "",
    },
  });
  const result = validateBoxOfficeApplication(input);
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.film.directorName, "Rishab Shetty");
  assert.equal(result.value.film.productionCompany, "Example Pictures");
  assert.notEqual(result.value.film.productionCompany, result.value.applicant.company);
  assert.deepEqual(result.value.film.producerNames, ["Vijay Kiragandur"]);
  assert.deepEqual(result.value.film.castNames, ["Rishab Shetty", "Sapthami Gowda"]);
  assert.equal(result.value.film.priorFilmHistory, "");

  const tooManyCast = validateBoxOfficeApplication(applicationInput({
    film: {
      ...applicationInput().film,
      castNames: ["Actor A", "Actor B", "Actor C", "Actor D"],
    },
  }));
  assert.ok(tooManyCast.errors.some((message) => message.includes("at most 3 names")));
});

test("Box Office accepts zero gross and producer share only for forecast revenue rows", () => {
  const forecast = validateBoxOfficeApplication(applicationInput({
    revenueStreams: [{
      ...applicationInput().revenueStreams[0],
      classification: "forecast",
      grossAmount: 0,
      producerShareAmount: 0,
      deductionsAmount: 0,
    }],
  }));
  assert.deepEqual(forecast.errors, []);
  assert.equal(forecast.value.revenueStreams[0].classification, "forecast");
  assert.equal(forecast.value.revenueStreams[0].grossAmount, 0);
  assert.equal(forecast.value.revenueStreams[0].producerShareAmount, 0);

  const contracted = validateBoxOfficeApplication(applicationInput({
    revenueStreams: [{
      ...applicationInput().revenueStreams[0],
      grossAmount: 0,
      producerShareAmount: 0,
      deductionsAmount: 0,
    }],
  }));
  assert.ok(contracted.errors.some((message) => message.includes("gross amount must be a positive whole number")));
  assert.ok(contracted.errors.some((message) => message.includes("producer share must be a positive whole number")));
});

test("accepts all seven declared revenue categories and rejects duplicate stream fingerprints", () => {
  const categories = boxOfficeConfig.revenueCategories;
  const result = validateBoxOfficeApplication(applicationInput({
    revenueStreams: categories.map((category, index) => ({
      ...applicationInput().revenueStreams[0],
      category,
      agreementReference: `AGREEMENT-${index + 1}`,
      evidenceReference: `EVIDENCE-${index + 1}`,
      grossAmount: 1000 + index,
      producerShareAmount: 800 + index,
      deductionsAmount: 100,
      territory: index === 0 ? "India" : "Global",
    })),
  }));
  assert.equal(result.errors.length, 0);
  assert.deepEqual(result.value.revenueStreams.map(({ category }) => category), categories);

  const duplicate = validateBoxOfficeApplication(applicationInput({
    revenueStreams: [
      applicationInput().revenueStreams[0],
      { ...applicationInput().revenueStreams[0] },
    ],
  }));
  assert.ok(duplicate.errors.some((message) => message.includes("duplicates another revenue stream")));
});

test("reviewers can request revenue clarification without treating it as accepted or verified", () => {
  const application = {
    revenueStreams: [{
      id: "revenue-1",
      declaredNetProducerRevenue: 5000,
      reviewerAcceptedNetRevenueRupees: 4000,
      acceptanceStatus: "accepted",
      verificationStatus: "verified",
      verifiedNetProducerRevenueRupees: 4000,
      reviewHistory: [],
    }],
    reviewDecisions: [],
  };
  reviewBoxOfficeRevenueEntry(
    application,
    "revenue-1",
    "needs_clarification",
    {
      note: "Please provide a clearer settlement statement.",
      reviewerId: "reviewer-1",
    },
    new Date("2026-10-31T12:00:00.000Z"),
  );
  assert.equal(application.revenueStreams[0].acceptanceStatus, "needs_clarification");
  assert.equal(application.revenueStreams[0].verificationStatus, "not_verified");
  assert.equal(application.revenueStreams[0].reviewerAcceptedNetRevenueRupees, null);
  assert.equal(application.revenueStreams[0].verifiedNetProducerRevenueRupees, null);
  assert.equal(application.revenueStreams[0].reviewHistory[0].reviewerId, "reviewer-1");
  assert.equal(application.reviewDecisions[0].reason, "Please provide a clearer settlement statement.");
});

test("reviewers can mark revenue verified without changing supporting evidence", () => {
  const application = {
    revenueStreams: [{
      id: "revenue-1",
      declaredNetProducerRevenue: 0,
      reviewerAcceptedNetRevenueRupees: null,
      acceptanceStatus: "pending_human_review",
      verificationStatus: "not_verified",
      verifiedNetProducerRevenueRupees: null,
      evidenceReference: "",
      reviewHistory: [],
    }],
    reviewDecisions: [],
  };
  reviewBoxOfficeRevenueEntry(
    application,
    "revenue-1",
    "verified",
    {
      note: "Reviewer confirms the declared revenue decision.",
      reviewerId: "reviewer-1",
    },
    new Date("2026-10-31T12:00:00.000Z"),
  );
  assert.equal(application.revenueStreams[0].verificationStatus, "verified");
  assert.equal(application.revenueStreams[0].verifiedNetProducerRevenueRupees, null);
  assert.equal(application.revenueStreams[0].evidenceReference, "");
  assert.equal(application.reviewDecisions[0].decision, "verified");
});

test("reviewer authorization preserves provisioned legacy roles", () => {
  assert.equal(isUnderwriter({ role: "reviewer" }), true);
  assert.equal(isUnderwriter({ role: "underwriter" }), true);
  assert.equal(isUnderwriter({ role: "admin" }), true);
  assert.equal(isUnderwriter({ role: "customer" }), false);
  assert.equal(isUnderwriter({}), false);
});

test("Box Office rejects missing consent, repeated references, invalid money and dates", () => {
  const input = applicationInput({
    termsVersion: "retired-terms",
    acknowledgements: [],
    revenueStreams: [
      applicationInput().revenueStreams[0],
      { ...applicationInput().revenueStreams[0], grossAmount: -1 },
    ],
    release: { ...applicationInput().release, theatricalDate: "2099-02-31" },
  });
  const result = validateBoxOfficeApplication(input);
  assert.ok(result.errors.some((message) => message.includes("acknowledgements")));
  assert.ok(result.errors.some((message) => message.includes("theatrical release date")));
  assert.ok(result.errors.some((message) => message.includes("must be a positive whole number")));
  assert.ok(result.errors.some((message) => message.includes("references must be unique")));
  const duplicateEvidence = validateBoxOfficeApplication(applicationInput({
    revenueStreams: [
      applicationInput().revenueStreams[0],
      {
        ...applicationInput().revenueStreams[0],
        agreementReference: "AGREEMENT-002",
      },
    ],
  }));
  assert.ok(duplicateEvidence.errors.some((message) => message.includes("evidence references must be unique")));
});

test("Box Office calculations require reviewer-entered terms and never imply coverage", () => {
  assert.equal(calculateProducerNetRevenue({ producerShareAmount: 1000, deductionsAmount: 125 }), 875);
  const reviewerEstimate = calculateIndicativePremium({
    draftPayoutLimitRupees: 1000000,
    draftBaseRate: 0.02,
    draftRiskMultiplier: 1.5,
  });
  assert.equal(reviewerEstimate.estimatedPremiumRupees, 30000);
  assert.equal(reviewerEstimate.status, "illustrative_only");
  assert.equal(reviewerEstimate.termsSource, "reviewer-entered draft inputs; not an offer");
  assert.equal(
    reviewerEstimate.calculationConfigurationVersion,
    `${boxOfficeConfig.calculation.version}:reviewer-draft`,
  );
  assert.throws(() => calculateIndicativePremium({ draftPayoutLimitRupees: 1000, draftBaseRate: null, draftRiskMultiplier: 1 }));
  assert.equal(canIssuePolicy({ status: "approved_for_issuance", paymentStatus: "not_configured", approvedTerms: null }), false);
  assert.equal(canIssuePolicy({
    status: "approved_for_issuance",
    paymentStatus: "settled_by_configured_provider",
    approvedTerms: { underwriterId: "reviewer", termsVersion: "draft-v1" },
  }), true);
});

function approvedCalculationConfiguration(overrides = {}) {
  const config = structuredClone(boxOfficeConfig.calculation);
  config.approvals = {
    premiumMethodology: true,
    benchmark: true,
    coverageTrigger: true,
    qualifyingLoss: true,
    payoutFormula: true,
    revenueTreatment: true,
    ...overrides.approvals,
  };
  if (overrides.premium) config.premium = { ...config.premium, ...overrides.premium };
  if (overrides.deductiblePercentage !== undefined) {
    config.deductiblePercentage = overrides.deductiblePercentage;
  }
  if (overrides.version) config.version = overrides.version;
  return config;
}

test("Box Office premium uses the versioned illustrative configuration and validates inputs", () => {
  const config = boxOfficeConfig.calculation;
  const estimate = calculateConfiguredIndicativePremium({});
  assert.equal(estimate.estimatedPremiumRupees, 30000000);
  assert.equal(estimate.calculationConfigurationVersion, config.version);
  assert.equal(estimate.configurationStatus, "illustrative_only");
  assert.throws(() => calculateConfiguredIndicativePremium({ insuredLimitRupees: -1 }));
  assert.throws(() => calculateConfiguredIndicativePremium({ insuredLimitRupees: 1.5 }));
  assert.throws(() => calculateConfiguredIndicativePremium({ insuredLimitRupees: Number.POSITIVE_INFINITY }));
  assert.throws(() => calculateConfiguredIndicativePremium({ configuration: null }));
  const unversionedConfiguration = structuredClone(config);
  unversionedConfiguration.version = "";
  assert.throws(() => calculateConfiguredIndicativePremium({
    configuration: unversionedConfiguration,
  }));
  assert.equal(calculateRevenueShortfall({
    approvedBenchmarkRupees: 100,
    verifiedEligibleRevenueRupees: 50,
    benchmarkApproved: true,
    revenueVerified: true,
    configuration: unversionedConfiguration,
  }).status, "not_configured");
  assert.throws(() => calculateIndicativePremium({
    draftPayoutLimitRupees: 100000,
    draftBaseRate: Number.NaN,
    draftRiskMultiplier: 1,
  }));
  assert.throws(() => calculateConfiguredIndicativePremium({
    insuredLimitRupees: 1000000001,
  }));
});

test("eligible revenue counts only unique, accepted, verified contracted producer net receipts", () => {
  const result = calculateVerifiedEligibleRevenue({
    revenueStreams: [
      {
        receiptId: "theatrical-001",
        category: "theatrical_distribution",
        classification: "contracted",
        currency: "INR",
        grossAmount: 1000000,
        producerShareAmount: 600000,
        deductionsAmount: 50000,
        accepted: true,
        verified: true,
        evidenceReference: "settlement-record-1",
      },
      {
        receiptId: "ott-accepted",
        category: "ott_streaming",
        classification: "contracted",
        currency: "INR",
        grossAmount: 500000,
        producerShareAmount: 300000,
        deductionsAmount: 25000,
        accepted: true,
        verified: true,
        evidenceReference: "signed-ott-contract-and-statement",
      },
      {
        receiptId: "ott-forecast",
        category: "ott_streaming",
        classification: "forecast",
        currency: "INR",
        grossAmount: 0,
        producerShareAmount: 0,
        deductionsAmount: 0,
        accepted: true,
        verified: true,
        evidenceReference: "forecast-sheet",
      },
      {
        receiptId: "satellite-not-accepted",
        category: "satellite_television",
        classification: "contracted",
        currency: "INR",
        grossAmount: 500000,
        producerShareAmount: 200000,
        deductionsAmount: 0,
        accepted: false,
        verified: true,
        evidenceReference: "satellite-contract",
      },
      {
        receiptId: "music-unverified",
        category: "music_audio",
        classification: "contracted",
        currency: "INR",
        grossAmount: 300000,
        producerShareAmount: 180000,
        deductionsAmount: 0,
        accepted: true,
        verified: false,
        evidenceReference: "music-contract",
      },
    ],
  });
  assert.equal(result.verifiedEligibleRevenueRupees, 825000);
  assert.equal(result.includedReceipts.length, 2);
  assert.equal(result.excludedReceipts.length, 3);
  assert.equal(result.actualVerificationStatus, "requires_human_review");
  assert.equal(result.calculationConfigurationVersion, boxOfficeConfig.calculation.version);
  assert.throws(() => calculateVerifiedEligibleRevenue({
    revenueStreams: [
      { receiptId: "duplicate", grossAmount: 1, producerShareAmount: 1, deductionsAmount: 0 },
      { receiptId: " DUPLICATE ", grossAmount: 1, producerShareAmount: 1, deductionsAmount: 0 },
    ],
  }), /Duplicate revenue receipt identifier/);
  assert.throws(() => calculateVerifiedEligibleRevenue({
    revenueStreams: [{
      receiptId: "third-party",
      grossAmount: 100,
      producerShareAmount: 101,
      deductionsAmount: 0,
    }],
  }), /producer share exceeds gross revenue/);
});

test("shortfall calculation handles below, equal and above benchmark without implying a claim", () => {
  const configuration = approvedCalculationConfiguration();
  const calculate = (revenue) => calculateRevenueShortfall({
    approvedBenchmarkRupees: 150000000,
    verifiedEligibleRevenueRupees: revenue,
    benchmarkApproved: true,
    revenueVerified: true,
    configuration,
  });
  assert.equal(calculate(110000000).arithmeticShortfallRupees, 40000000);
  assert.equal(calculate(150000000).arithmeticShortfallRupees, 0);
  assert.equal(calculate(170000000).arithmeticShortfallRupees, 0);
  assert.equal(calculate(110000000).payableClaim, false);
  assert.equal(calculate(110000000).status, "arithmetic_only_not_claim_eligibility");
  assert.equal(calculateRevenueShortfall({
    approvedBenchmarkRupees: 150000000,
    verifiedEligibleRevenueRupees: 110000000,
    benchmarkApproved: false,
    revenueVerified: true,
  }).status, "not_configured");
  assert.equal(calculateRevenueShortfall({
    approvedBenchmarkRupees: 150000000,
    verifiedEligibleRevenueRupees: 110000000,
    benchmarkApproved: true,
    revenueVerified: false,
    configuration,
  }).status, "not_yet_eligible");
  assert.throws(() => calculateRevenueShortfall({
    approvedBenchmarkRupees: 150000000,
    verifiedEligibleRevenueRupees: -1,
    benchmarkApproved: true,
    revenueVerified: true,
    configuration,
  }));
});

test("payout arithmetic requires explicit approval and keeps claim, eligible loss and payout distinct", () => {
  const config = approvedCalculationConfiguration({
    deductiblePercentage: 0.1,
    premium: { defaultInsuredLimitRupees: 300000000 },
    version: "box-office-calculation-test-v1",
  });
  const result = calculateIllustrativePayout({
    claimedAmountRupees: 400000000,
    verifiedEligibleLossRupees: 400000000,
    qualifyingEligibleLossRupees: 400000000,
    qualifyingLossEstablished: true,
    requiredEvidenceVerified: true,
    configuration: config,
  });
  assert.equal(result.deductibleAmountRupees, 40000000);
  assert.equal(result.amountAfterDeductibleRupees, 360000000);
  assert.equal(result.illustrativePayoutRupees, 300000000);
  assert.equal(result.approvedPayoutRupees, null);
  assert.equal(result.claimedAmountRupees, 400000000);
  assert.equal(result.verifiedEligibleLossRupees, 400000000);
  assert.equal(result.qualifyingEligibleLossRupees, 400000000);
  assert.equal(result.calculationConfigurationVersion, config.version);
  assert.equal(calculateIllustrativePayout({
    claimedAmountRupees: 100000,
    verifiedEligibleLossRupees: 100000,
    qualifyingEligibleLossRupees: 100000,
    qualifyingLossEstablished: true,
  }).status, "not_configured");
  assert.equal(calculateIllustrativePayout({
    claimedAmountRupees: 100000,
    verifiedEligibleLossRupees: 100000,
    qualifyingEligibleLossRupees: 100000,
    qualifyingLossEstablished: false,
    configuration: config,
  }).status, "not_yet_eligible");
  assert.equal(calculateIllustrativePayout({
    verifiedEligibleLossRupees: 100000,
    qualifyingEligibleLossRupees: 100000,
    qualifyingLossEstablished: true,
    requiredEvidenceVerified: false,
    configuration: config,
  }).status, "not_yet_eligible");
  assert.throws(() => calculateIllustrativePayout({
    verifiedEligibleLossRupees: -1,
    configuration: config,
  }));
  assert.throws(() => calculateIllustrativePayout({
    verifiedEligibleLossRupees: 100,
    qualifyingEligibleLossRupees: 101,
    qualifyingLossEstablished: true,
    requiredEvidenceVerified: true,
    configuration: config,
  }));
});

test("Box Office deadlines and release date changes remain review-only", () => {
  assert.deepEqual(getApplicationDeadlines("2099-06-15"), {
    documentDueDate: "2099-05-16",
    premiumDueDate: "2099-06-29",
    documentDaysBeforeRelease: 30,
    premiumDaysAfterRelease: 14,
    source: "configured simulated billing rule",
  });
  assert.equal(classifyReleaseDateChange("2099-06-15", "2099-06-10").type, "advance");
  assert.equal(classifyReleaseDateChange("2099-06-15", "2099-07-01").type, "postponement");
  assert.equal(classifyReleaseDateChange("2099-06-15", "2099-06-15"), null);
});

test("billing schedules use the release date plus fourteen calendar days", () => {
  const fullSchedule = createBillingSchedule(1000, "2099-06-15", { plan: "full" });
  assert.equal(fullSchedule.installmentCount, 1);
  assert.equal(fullSchedule.installments[0].amountRupees, 1000);
  const schedule = createBillingSchedule(1001, "2099-06-15", {
    plan: "installments",
    installmentCount: 2,
  });
  assert.equal(schedule.dueDate, "2099-06-29");
  assert.deepEqual(
    schedule.installments.map(({ amountRupees }) => amountRupees),
    [500, 501],
  );
  assert.throws(() =>
    createBillingSchedule(1000, "2099-06-15", {
      plan: "installments",
      installmentCount: 13,
    }),
  );
});

test("Box Office release conflicts and review flags are non-decision screening", () => {
  const candidate = validateBoxOfficeApplication(applicationInput()).value;
  const sameMarket = {
    id: "BO-other",
    status: "submitted",
    film: { territory: "india" },
    release: { theatricalDate: "2099-06-20" },
  };
  assert.equal(findReleaseConflicts([sameMarket], candidate).length, 1);
  assert.ok(assessApplicationReviewFlags(candidate, 1).some((flag) => flag.code === "release_schedule_conflict"));
  const foreignRevenue = validateBoxOfficeApplication(applicationInput({
    revenueStreams: [{ ...applicationInput().revenueStreams[0], currency: "USD" }],
  })).value;
  assert.equal(foreignRevenue.selfDeclaredContractedNetRevenueRupees, 0);
  assert.ok(assessApplicationReviewFlags(foreignRevenue).some((flag) => flag.code === "currency_conversion_unconfigured"));
});

test("Box Office audit history chains reviewer/customer events", () => {
  const app = {};
  const first = appendAuditEvent(app, "submitted", "owner-1", { status: "submitted" }, new Date("2099-01-01T00:00:00Z"));
  const second = appendAuditEvent({ auditEvents: first }, "change_requested", "owner-1", { date: "2099-02-01" }, new Date("2099-01-02T00:00:00Z"));
  assert.equal(first.length, 1);
  assert.equal(second.length, 2);
  assert.equal(second[1].previousHash, first[0].hash);
  assert.match(second[0].hash, /^[a-f0-9]{64}$/);
});

test("claim eligibility uses the entered incident date after release plus 100 days", () => {
  assert.equal(getClaimEligibilityDate("2026-01-01"), "2026-04-11");
  assert.equal(getClaimEligibility({ movieReleaseDate: "2026-01-01" }, "2026-04-10").eligible, false);
  assert.equal(getClaimEligibility({ movieReleaseDate: "2026-01-01" }, "2026-04-11").eligible, true);
  assert.equal(getClaimEligibility({ movieReleaseDate: "2026-01-01" }, "2026-10-30").eligible, true);
  assert.equal(getClaimEligibility({}, "2026-10-30").status, "not_eligible");
});

test("payout calculation applies the threshold floor and insured-limit cap", () => {
  assert.equal(calculateClaimPayout({
    revenueThresholdRupees: 1000,
    insuredLimitRupees: 500,
    verifiedEligibleRevenueRupees: 200,
  }).payoutRupees, 500);
  assert.equal(calculateClaimPayout({
    revenueThresholdRupees: 1000,
    insuredLimitRupees: 500,
    verifiedEligibleRevenueRupees: 1000,
  }).payoutRupees, 0);
  assert.equal(calculateClaimPayout({
    revenueThresholdRupees: 1000,
    insuredLimitRupees: 500,
    verifiedEligibleRevenueRupees: 1200,
  }).payoutRupees, 0);
});

test("revenue duplicate detection distinguishes economic duplicates from legitimate same-amount entries", () => {
  const existing = [{
    id: "one",
    receiptId: "RECEIPT-1",
    category: "theatrical_distribution",
    currency: "INR",
    territory: "India",
    transactionDate: "2026-05-01",
    counterparty: "Distributor A",
    grossAmount: 1000,
    producerShareAmount: 600,
    deductionsAmount: 0,
  }];
  assert.equal(findDuplicateRevenueEvidence(existing, { ...existing[0], receiptId: "RECEIPT-2" }).id, "one");
  assert.equal(findDuplicateRevenueEvidence(existing, { ...existing[0], receiptId: "RECEIPT-2", counterparty: "Distributor B" }), null);
});
