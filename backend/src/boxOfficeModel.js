import { createHash, randomUUID } from "node:crypto";
import { boxOfficeConfig } from "../../frontend/src/coverageData.js";

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const allowedCurrencies = new Set(boxOfficeConfig.supportedCurrencies);
const allowedCategories = new Set(boxOfficeConfig.revenueCategories);
const allowedClassifications = new Set(boxOfficeConfig.revenueClassifications);
const allowedDocumentStates = new Set(boxOfficeConfig.documentStates);
const allowedStatuses = new Set(boxOfficeConfig.statuses);
const consentIds = new Set(
  boxOfficeConfig.applicationAcknowledgements.map(({ id }) => id),
);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value, label, min, max, errors, required = true) {
  if (!required && (value === undefined || value === null || value === "")) {
    return "";
  }
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) {
    errors.push(`${label} must be between ${min} and ${max} characters.`);
    return "";
  }
  return value.trim();
}

function personNames(value, label, maximum, errors) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push(`${label} must be an array of names.`);
    return [];
  }
  if (value.length > maximum) errors.push(`${label} may contain at most ${maximum} names.`);
  const names = value.slice(0, maximum).map((name, index) =>
    text(name, `${label} name ${index + 1}`, 2, 120, errors),
  );
  if (new Set(names.map((name) => name.toLocaleLowerCase())).size !== names.length) {
    errors.push(`${label} must not contain duplicate names.`);
  }
  return names;
}

function amount(value, label, errors, allowZero = false) {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) {
    errors.push(`${label} must be a ${allowZero ? "non-negative" : "positive"} whole number.`);
    return 0;
  }
  return value;
}

export function parseCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? timestamp
    : null;
}

export function getClaimEligibilityDate(releaseDate) {
  const releaseTimestamp = parseCalendarDate(releaseDate);
  if (releaseTimestamp === null) return null;
  return new Date(releaseTimestamp + 100 * DAY_IN_MS).toISOString().slice(0, 10);
}

export function getClaimEligibility(policy, incidentDate) {
  const releaseDate = policy?.movieReleaseDate ?? policy?.releaseDate;
  const eligibilityDate = getClaimEligibilityDate(releaseDate);
  if (!eligibilityDate) {
    return {
      status: "not_eligible",
      eligible: false,
      eligibilityDate: null,
      reason: "The issued policy has no valid release date.",
    };
  }
  const incidentTimestamp = parseCalendarDate(incidentDate);
  if (incidentTimestamp === null) {
    return {
      status: "not_eligible",
      eligible: false,
      eligibilityDate,
      reason: "Enter an incident date on or after the policy eligibility date.",
    };
  }
  const eligible = incidentDate >= eligibilityDate;
  const coverageEndDate =
    policy?.coverageEndDate ??
    policy?.claimRules?.coverageEndDate ??
    policy?.snapshot?.claimRules?.coverageEndDate ??
    null;
  const withinCoveragePeriod =
    coverageEndDate === null ||
    (parseCalendarDate(coverageEndDate) !== null && incidentDate <= coverageEndDate);
  return {
    status: eligible && withinCoveragePeriod ? "eligible" : "not_eligible",
    eligible: eligible && withinCoveragePeriod,
    eligibilityDate,
    reason: eligible && withinCoveragePeriod
      ? "The incident date is within the policy claim window."
      : !eligible
        ? `Claims become eligible on ${eligibilityDate}.`
        : `The incident date is outside the policy coverage period ending ${coverageEndDate}.`,
  };
}

export function transitionClaimStatus(claim, nextStatus, actorId, reason, now = new Date()) {
  const transitions = {
    pending_review: new Set(["under_review", "evidence_required", "rejected"]),
    submitted: new Set(["under_review", "evidence_required", "rejected"]),
    under_review: new Set(["evidence_required", "approved", "rejected"]),
    evidence_required: new Set(["under_review", "rejected"]),
    approved: new Set(["payout_pending", "paid"]),
    payout_pending: new Set(["paid"]),
    rejected: new Set([]),
    paid: new Set([]),
  };
  if (!transitions[claim.status]?.has(nextStatus)) {
    throw Object.assign(
      new Error(`Claim cannot transition from ${claim.status} to ${nextStatus}.`),
      { status: 409 },
    );
  }
  if (typeof reason !== "string" || reason.trim().length < 5 || reason.length > 1000) {
    throw Object.assign(new Error("Provide a claim status reason between 5 and 1000 characters."), {
      status: 422,
    });
  }
  const occurredAt = now.toISOString();
  claim.status = nextStatus;
  claim.updatedAt = occurredAt;
  claim.statusHistory ??= [];
  claim.statusHistory.push({ status: nextStatus, occurredAt, actorId, reason: reason.trim() });
  return claim;
}

function revenueFingerprint(entry) {
  return [
    entry.category,
    entry.currency,
    entry.territory,
    entry.transactionDate ?? entry.date ?? "",
    entry.counterparty ?? "",
    entry.grossAmount,
    entry.producerShareAmount,
    entry.deductionsAmount,
  ].map((value) => String(value ?? "").trim().toLocaleLowerCase()).join("|");
}

export function findDuplicateRevenueEvidence(entries, candidate) {
  const receiptId = String(candidate.receiptId ?? candidate.documentId ?? "").trim().toLocaleLowerCase();
  const fingerprint = revenueFingerprint(candidate);
  return entries.find((entry) => {
    const existingReceiptId = String(entry.receiptId ?? entry.documentId ?? "").trim().toLocaleLowerCase();
    return (receiptId && existingReceiptId === receiptId) ||
      (fingerprint && revenueFingerprint(entry) === fingerprint);
  }) ?? null;
}

export function calculateClaimPayout({
  revenueThresholdRupees,
  insuredLimitRupees,
  verifiedEligibleRevenueRupees,
}) {
  if (!validRupeeAmount(revenueThresholdRupees, { allowZero: false }) ||
      !validRupeeAmount(insuredLimitRupees, { allowZero: false }) ||
      !validRupeeAmount(verifiedEligibleRevenueRupees)) {
    throw Object.assign(new Error("Payout inputs must be valid whole-rupee amounts."), { status: 422 });
  }
  const shortfallRupees = Math.max(0, revenueThresholdRupees - verifiedEligibleRevenueRupees);
  const payoutRupees = Math.min(shortfallRupees, insuredLimitRupees);
  return {
    revenueThresholdRupees,
    insuredLimitRupees,
    verifiedEligibleRevenueRupees,
    shortfallRupees,
    payoutRupees,
    formula: "min(max(0, revenueThresholdRupees - verifiedEligibleRevenueRupees), insuredLimitRupees)",
  };
}

export function getApplicationDeadlines(releaseDate) {
  const releaseTimestamp = parseCalendarDate(releaseDate);
  if (releaseTimestamp === null) return null;
  const documentDueDate = new Date(
    releaseTimestamp - boxOfficeConfig.deadlineRules.documentDaysBeforeRelease * DAY_IN_MS,
  ).toISOString().slice(0, 10);
  const premiumDueDate = new Date(
    releaseTimestamp + boxOfficeConfig.billing.premiumDueDaysAfterRelease * DAY_IN_MS,
  ).toISOString().slice(0, 10);
  return {
    documentDueDate,
    premiumDueDate,
    documentDaysBeforeRelease: boxOfficeConfig.deadlineRules.documentDaysBeforeRelease,
    premiumDaysAfterRelease: boxOfficeConfig.billing.premiumDueDaysAfterRelease,
    source: "configured simulated billing rule",
  };
}

export function createBillingSchedule(
  totalPremiumRupees,
  releaseDate,
  { plan = "full", installmentCount = 1 } = {},
) {
  if (!Number.isSafeInteger(totalPremiumRupees) || totalPremiumRupees <= 0) {
    throw new Error("Total premium must be a positive whole-rupee amount.");
  }
  const releaseTimestamp = parseCalendarDate(releaseDate);
  if (releaseTimestamp === null) throw new Error("Policy release date is invalid.");
  if (!["full", "installments"].includes(plan)) {
    throw new Error("Payment plan must be full or installments.");
  }
  const count = plan === "full" ? 1 : installmentCount;
  if (
    !Number.isSafeInteger(count) ||
    count < (plan === "full" ? 1 : 2) ||
    count > boxOfficeConfig.billing.maximumInstallmentCount
  ) {
    throw new Error(`Installment count must be between 2 and ${boxOfficeConfig.billing.maximumInstallmentCount}.`);
  }
  const dueDate = new Date(
    releaseTimestamp + boxOfficeConfig.billing.premiumDueDaysAfterRelease * DAY_IN_MS,
  ).toISOString().slice(0, 10);
  const baseAmount = Math.floor(totalPremiumRupees / count);
  const remainder = totalPremiumRupees - baseAmount * count;
  return {
    plan,
    installmentCount: count,
    dueDate,
    installments: Array.from({ length: count }, (_, index) => ({
      id: `INST-${index + 1}`,
      amountRupees: baseAmount + (index === count - 1 ? remainder : 0),
      dueDate,
      paidAmountRupees: 0,
      status: "unpaid",
      paymentId: null,
    })),
  };
}

export function calculateProducerNetRevenue(stream) {
  if (
    !isRecord(stream) ||
    !Number.isSafeInteger(stream.producerShareAmount) ||
    stream.producerShareAmount < 0 ||
    !Number.isSafeInteger(stream.deductionsAmount) ||
    stream.deductionsAmount < 0 ||
    stream.deductionsAmount > stream.producerShareAmount
  ) {
    throw new Error("Producer share and deductions must be valid non-negative whole-rupee amounts.");
  }
  return stream.producerShareAmount - stream.deductionsAmount;
}

function validCalculationConfiguration(configuration) {
  return Boolean(
    isRecord(configuration) &&
    typeof configuration.version === "string" &&
    configuration.version.trim() &&
    configuration.status === "illustrative_only" &&
    configuration.currency === "INR" &&
    isRecord(configuration.premium) &&
    Number.isFinite(configuration.premium.baseRate) &&
    configuration.premium.baseRate > 0 &&
    configuration.premium.baseRate <= 1 &&
    Number.isFinite(configuration.premium.riskFactor) &&
    configuration.premium.riskFactor > 0 &&
    configuration.premium.riskFactor <= 10 &&
    Number.isSafeInteger(configuration.premium.defaultInsuredLimitRupees) &&
    configuration.premium.defaultInsuredLimitRupees > 0 &&
    Number.isSafeInteger(configuration.premium.maximumInsuredLimitRupees) &&
    configuration.premium.maximumInsuredLimitRupees >= configuration.premium.defaultInsuredLimitRupees &&
    Number.isFinite(configuration.deductiblePercentage) &&
    configuration.deductiblePercentage >= 0 &&
    configuration.deductiblePercentage < 1 &&
    Array.isArray(configuration.eligibleRevenueCategories) &&
    configuration.eligibleRevenueCategories.every(
      (category) => typeof category === "string" && category.trim(),
    ) &&
    isRecord(configuration.approvals)
  );
}

function assertCalculationConfiguration(configuration) {
  if (!validCalculationConfiguration(configuration)) {
    throw new Error("A complete, versioned Box Office calculation configuration is required.");
  }
}

export function calculateConfiguredIndicativePremium({
  insuredLimitRupees,
  configuration = boxOfficeConfig.calculation,
}) {
  assertCalculationConfiguration(configuration);
  const limit = insuredLimitRupees ?? configuration.premium.defaultInsuredLimitRupees;
  if (
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    limit > configuration.premium.maximumInsuredLimitRupees
  ) {
    throw new Error("Insured limit must be a positive whole-rupee amount within the configured maximum.");
  }
  const estimatedPremiumRupees = Math.round(
    limit * configuration.premium.baseRate * configuration.premium.riskFactor,
  );
  if (!Number.isSafeInteger(estimatedPremiumRupees)) {
    throw new Error("Illustrative premium exceeds the supported whole-rupee range.");
  }
  return {
    estimatedPremiumRupees,
    status: "illustrative_only",
    termsSource: "academic configuration; not an offer",
    calculationConfigurationVersion: configuration.version,
    configurationStatus: configuration.status,
    ratingInputs: {
      insuredLimitRupees: limit,
      baseRate: configuration.premium.baseRate,
      riskFactor: configuration.premium.riskFactor,
      currency: configuration.currency,
    },
  };
}

export function calculateIndicativePremium({
  draftPayoutLimitRupees,
  draftRiskMultiplier,
  draftBaseRate,
  configuration = boxOfficeConfig.calculation,
}) {
  assertCalculationConfiguration(configuration);
  const reviewerConfiguration = {
    ...configuration,
    premium: {
      ...configuration.premium,
      defaultInsuredLimitRupees: draftPayoutLimitRupees,
      baseRate: draftBaseRate,
      riskFactor: draftRiskMultiplier,
    },
    version: `${configuration.version}:reviewer-draft`,
  };
  const estimate = calculateConfiguredIndicativePremium({
    insuredLimitRupees: draftPayoutLimitRupees,
    configuration: reviewerConfiguration,
  });
  return {
    ...estimate,
    status: "illustrative_only",
    termsSource: "reviewer-entered draft inputs; not an offer",
    configurationStatus: "reviewer_draft",
  };
}

function validRupeeAmount(value, { allowZero = true } = {}) {
  return Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1);
}

export function calculateVerifiedEligibleRevenue({
  revenueStreams,
  configuration = boxOfficeConfig.calculation,
}) {
  assertCalculationConfiguration(configuration);
  if (!Array.isArray(revenueStreams)) {
    throw new Error("Reviewed revenue streams must be provided as an array.");
  }
  const seenReceipts = new Set();
  const excludedReceipts = [];
  let verifiedEligibleRevenueRupees = 0;
  const includedReceipts = [];

  for (const stream of revenueStreams) {
    if (!isRecord(stream)) {
      throw new Error("Each reviewed revenue receipt must be an object.");
    }
    const receiptId = typeof stream.receiptId === "string" ? stream.receiptId.trim() : "";
    if (!receiptId) throw new Error("Each revenue receipt requires a unique receipt identifier.");
    const receiptKey = receiptId.toLocaleLowerCase();
    if (seenReceipts.has(receiptKey)) {
      throw new Error(`Duplicate revenue receipt identifier: ${receiptId}.`);
    }
    seenReceipts.add(receiptKey);

    for (const field of ["grossAmount", "producerShareAmount", "deductionsAmount"]) {
      const forecastAllowsZero =
        stream.classification === "forecast" && field !== "deductionsAmount";
      if (!validRupeeAmount(stream[field], {
        allowZero: field !== "grossAmount" || forecastAllowsZero,
      })) {
        throw new Error(`Revenue receipt ${receiptId} has an invalid ${field}.`);
      }
    }
    if (stream.producerShareAmount > stream.grossAmount) {
      throw new Error(`Revenue receipt ${receiptId} producer share exceeds gross revenue.`);
    }
    if (stream.deductionsAmount > stream.producerShareAmount) {
      throw new Error(`Revenue receipt ${receiptId} deductions exceed producer share.`);
    }

    let exclusionReason = "";
    if (stream.classification !== "contracted") exclusionReason = "not_contracted";
    else if (stream.accepted !== true) exclusionReason = "not_explicitly_accepted";
    else if (stream.verified !== true) exclusionReason = "not_verified";
    else if (!configuration.eligibleRevenueCategories.includes(stream.category)) {
      exclusionReason = "revenue_category_not_configured";
    } else if (stream.currency !== configuration.currency) {
      exclusionReason = "currency_not_configured";
    } else if (typeof stream.evidenceReference !== "string" || !stream.evidenceReference.trim()) {
      exclusionReason = "required_evidence_missing";
    }

    if (exclusionReason) {
      excludedReceipts.push({ receiptId, reason: exclusionReason });
      continue;
    }
    const netProducerRevenue = calculateProducerNetRevenue(stream);
    verifiedEligibleRevenueRupees += netProducerRevenue;
    if (!Number.isSafeInteger(verifiedEligibleRevenueRupees)) {
      throw new Error("Verified eligible revenue exceeds the supported whole-rupee range.");
    }
    includedReceipts.push({ receiptId, netProducerRevenueRupees: netProducerRevenue });
  }

  return {
    verifiedEligibleRevenueRupees,
    status: "reviewed_revenue_calculation_only",
    calculationConfigurationVersion: configuration.version,
    includedReceipts,
    excludedReceipts,
    actualVerificationStatus: "requires_human_review",
  };
}

export function reviewBoxOfficeRevenueEntry(
  application,
  entryId,
  decision,
  { note, acceptedNetRevenueRupees, reviewerId },
  now = new Date(),
) {
  const normalizedDecision = decision === "accept"
    ? "accepted"
    : decision === "exclude"
      ? "rejected"
      : decision;
  const invalidDecision = (message) => {
    throw Object.assign(new Error(message), { status: 422 });
  };
  if (typeof note !== "string" || note.trim().length < 5 || note.length > 1000) {
    invalidDecision("Provide a reviewer rationale between 5 and 1000 characters.");
  }
  const entry = application.revenueStreams.find(({ id }) => id === entryId);
  if (!entry) invalidDecision("Revenue entry was not found.");
  const occurredAt = now.toISOString();

  if (normalizedDecision === "accepted" || normalizedDecision === "rejected") {
    if (normalizedDecision === "accepted") {
      const acceptedAmount = acceptedNetRevenueRupees ?? entry.declaredNetProducerRevenue;
      if (
        !validRupeeAmount(acceptedAmount) ||
        acceptedAmount > entry.declaredNetProducerRevenue
      ) {
        invalidDecision("Reviewer-accepted revenue must be a non-negative whole-rupee amount no greater than the declared net.");
      }
      entry.reviewerAcceptedNetRevenueRupees = acceptedAmount;
      entry.acceptanceStatus = "accepted";
      entry.verificationStatus = "not_verified";
      entry.verifiedNetProducerRevenueRupees = null;
    } else {
      entry.reviewerAcceptedNetRevenueRupees = null;
      entry.acceptanceStatus = "rejected";
      entry.verificationStatus = "not_verified";
      entry.verifiedNetProducerRevenueRupees = null;
    }
  } else if (normalizedDecision === "needs_clarification") {
    entry.reviewerAcceptedNetRevenueRupees = null;
    entry.acceptanceStatus = "needs_clarification";
    entry.verificationStatus = "not_verified";
    entry.verifiedNetProducerRevenueRupees = null;
  } else if (normalizedDecision === "verified" || normalizedDecision === "unverified") {
    entry.verificationStatus = normalizedDecision === "verified" ? "verified" : "not_verified";
    entry.verifiedNetProducerRevenueRupees =
      normalizedDecision === "verified" ? entry.reviewerAcceptedNetRevenueRupees : null;
  } else {
    invalidDecision("Select an accepted, rejected, needs-clarification, verified or unverified revenue decision.");
  }

  const record = {
    decision: normalizedDecision,
    reason: note.trim(),
    reviewerId,
    occurredAt,
    ...(normalizedDecision === "accepted"
      ? { acceptedNetRevenueRupees: entry.reviewerAcceptedNetRevenueRupees }
      : {}),
  };
  entry.reviewHistory ??= [];
  entry.reviewHistory.push(record);
  application.reviewDecisions ??= [];
  application.reviewDecisions.push({
    ...record,
    revenueEntryId: entry.id,
  });
  return entry;
}

export function calculateRevenueShortfall({
  approvedBenchmarkRupees,
  verifiedEligibleRevenueRupees,
  benchmarkApproved = false,
  revenueVerified = false,
  configuration = boxOfficeConfig.calculation,
}) {
  if (
    approvedBenchmarkRupees !== null &&
    approvedBenchmarkRupees !== undefined &&
    !validRupeeAmount(approvedBenchmarkRupees, { allowZero: false })
  ) {
    throw new Error("Approved benchmark must be a positive whole-rupee amount.");
  }
  if (
    verifiedEligibleRevenueRupees !== null &&
    verifiedEligibleRevenueRupees !== undefined &&
    !validRupeeAmount(verifiedEligibleRevenueRupees)
  ) {
    throw new Error("Verified eligible revenue must be a non-negative whole-rupee amount.");
  }
  if (!validCalculationConfiguration(configuration)) {
    return {
      status: "not_configured",
      reason: "A valid versioned calculation configuration is required.",
      arithmeticShortfallRupees: null,
      calculationConfigurationVersion: null,
      payableClaim: false,
    };
  }
  if (configuration.approvals.benchmark !== true || benchmarkApproved !== true) {
    return {
      status: "not_configured",
      reason: "An approved benchmark is required before calculating a revenue shortfall.",
      arithmeticShortfallRupees: null,
      calculationConfigurationVersion: configuration.version,
      payableClaim: false,
    };
  }
  if (approvedBenchmarkRupees === null || approvedBenchmarkRupees === undefined) {
    return {
      status: "not_yet_eligible",
      reason: "An approved benchmark amount is required.",
      arithmeticShortfallRupees: null,
      calculationConfigurationVersion: configuration.version,
      payableClaim: false,
    };
  }
  if (
    configuration.approvals.revenueTreatment !== true ||
    revenueVerified !== true ||
    verifiedEligibleRevenueRupees === null ||
    verifiedEligibleRevenueRupees === undefined
  ) {
    return {
      status: "not_yet_eligible",
      reason: "Verified eligible revenue and approved revenue treatment are required.",
      arithmeticShortfallRupees: null,
      calculationConfigurationVersion: configuration.version,
      payableClaim: false,
    };
  }
  return {
    status: "arithmetic_only_not_claim_eligibility",
    approvedBenchmarkRupees,
    verifiedEligibleRevenueRupees,
    arithmeticShortfallRupees: Math.max(
      0,
      approvedBenchmarkRupees - verifiedEligibleRevenueRupees,
    ),
    calculationConfigurationVersion: configuration.version,
    payableClaim: false,
  };
}

export function calculateIllustrativePayout({
  claimedAmountRupees = null,
  verifiedEligibleLossRupees = null,
  qualifyingEligibleLossRupees = null,
  qualifyingLossEstablished = false,
  requiredEvidenceVerified = false,
  configuration = boxOfficeConfig.calculation,
}) {
  for (const [label, value] of [
    ["Claimed amount", claimedAmountRupees],
    ["Verified eligible loss", verifiedEligibleLossRupees],
    ["Qualifying eligible loss", qualifyingEligibleLossRupees],
  ]) {
    if (value !== null && value !== undefined && !validRupeeAmount(value)) {
      throw new Error(`${label} must be a non-negative whole-rupee amount.`);
    }
  }
  if (!validCalculationConfiguration(configuration)) {
    return {
      status: "not_configured",
      reason: "A valid versioned calculation configuration is required.",
      claimedAmountRupees,
      verifiedEligibleLossRupees,
      qualifyingEligibleLossRupees,
      illustrativePayoutRupees: null,
      approvedPayoutRupees: null,
      calculationConfigurationVersion: null,
    };
  }
  const approvals = configuration.approvals;
  if (
    approvals.revenueTreatment !== true ||
    approvals.coverageTrigger !== true ||
    approvals.qualifyingLoss !== true ||
    approvals.payoutFormula !== true
  ) {
    return {
      status: "not_configured",
      reason: "Approved trigger, qualifying-loss conditions and payout formula are required.",
      claimedAmountRupees,
      verifiedEligibleLossRupees,
      qualifyingEligibleLossRupees,
      illustrativePayoutRupees: null,
      approvedPayoutRupees: null,
      calculationConfigurationVersion: configuration.version,
    };
  }
  if (
    qualifyingLossEstablished !== true ||
    requiredEvidenceVerified !== true ||
    verifiedEligibleLossRupees === null ||
    qualifyingEligibleLossRupees === null
  ) {
    return {
      status: "not_yet_eligible",
      reason: "A human-established qualifying loss, verified eligible-loss amount and required evidence are required.",
      claimedAmountRupees,
      verifiedEligibleLossRupees,
      qualifyingEligibleLossRupees,
      illustrativePayoutRupees: null,
      approvedPayoutRupees: null,
      calculationConfigurationVersion: configuration.version,
    };
  }
  if (qualifyingEligibleLossRupees > verifiedEligibleLossRupees) {
    throw new Error("Qualifying eligible loss cannot exceed verified eligible loss.");
  }
  const deductibleAmountRupees = Math.round(
    qualifyingEligibleLossRupees * configuration.deductiblePercentage,
  );
  const amountAfterDeductibleRupees = Math.max(
    0,
    qualifyingEligibleLossRupees - deductibleAmountRupees,
  );
  const illustrativePayoutRupees = Math.min(
    configuration.premium.defaultInsuredLimitRupees,
    amountAfterDeductibleRupees,
  );
  return {
    status: "illustrative_only_not_claim_decision",
    claimedAmountRupees,
    verifiedEligibleLossRupees,
    qualifyingEligibleLossRupees,
    deductiblePercentage: configuration.deductiblePercentage,
    deductibleAmountRupees,
    amountAfterDeductibleRupees,
    illustrativePayoutRupees,
    approvedPayoutRupees: null,
    calculationConfigurationVersion: configuration.version,
    configurationStatus: configuration.status,
  };
}

export function validateBoxOfficeConsent(payload) {
  const errors = [];
  if (payload?.termsVersion !== boxOfficeConfig.termsVersion) {
    errors.push("Review and accept the current Box Office terms version.");
  }
  const selected = payload?.acknowledgements;
  if (
    !Array.isArray(selected) ||
    selected.length !== consentIds.size ||
    new Set(selected).size !== consentIds.size ||
    selected.some((id) => !consentIds.has(id))
  ) {
    errors.push("All required Box Office acknowledgements must be accepted.");
  }
  return errors;
}

export function validateBoxOfficeApplication(payload, now = new Date()) {
  const errors = [];
  if (!isRecord(payload)) {
    return { errors: ["Application details must be a JSON object."] };
  }
  const applicant = isRecord(payload.applicant) ? payload.applicant : {};
  const film = isRecord(payload.film) ? payload.film : {};
  const release = isRecord(payload.release) ? payload.release : {};

  const applicantName = text(applicant.name, "Applicant name", 2, 120, errors);
  const applicantEmail = text(applicant.email, "Applicant email", 3, 254, errors).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail)) {
    errors.push("Enter a valid applicant email address.");
  }
  const applicantPhone = text(applicant.phone, "Applicant phone", 7, 24, errors);
  const phoneDigits = applicantPhone.replace(/\D/g, "");
  if (!/^[+()\d\s.-]+$/.test(applicantPhone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
    errors.push("Enter a valid applicant phone number.");
  }
  const company = text(applicant.company, "Production company", 2, 160, errors);
  const applicantRole = text(applicant.role, "Applicant role", 2, 80, errors);
  const filmTitle = text(film.title, "Film title", 2, 160, errors);
  const filmType = text(film.type, "Film type", 2, 80, errors);
  const genre = text(film.genre, "Genre", 2, 80, errors);
  const language = text(film.language, "Primary language", 2, 80, errors);
  const productionCompany = text(
    film.productionCompany,
    "Film production company",
    2,
    160,
    errors,
    false,
  );
  const directorName = text(film.directorName, "Director name", 2, 120, errors, false);
  const producerNames = personNames(film.producerNames, "Producer names", 2, errors);
  const castNames = personNames(film.castNames, "Cast names", 3, errors);
  const territory = text(film.territory, "Release territory", 2, 120, errors);
  const ownershipInterest = text(film.ownershipInterest, "Applicant rights or financial interest", 2, 800, errors);
  const productionBudgetRupees = amount(
    film.productionBudgetRupees,
    "Production budget in rupees",
    errors,
  );
  const productionStatus = text(film.productionStatus, "Production status", 2, 80, errors);
  const financingSummary = text(film.financingSummary, "Financing summary", 2, 1200, errors);
  const priorFilmHistory = text(
    film.priorFilmHistory,
    "Optional applicant-supplied track-record context",
    2,
    1200,
    errors,
    false,
  );
  const releaseDate = release.theatricalDate;
  const releaseTimestamp = parseCalendarDate(releaseDate);
  if (releaseTimestamp === null) errors.push("Enter a valid proposed theatrical release date.");
  else if (releaseTimestamp <= Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) {
    errors.push("The proposed theatrical release date must be in the future.");
  }
  const dateCertainty = release.dateCertainty;
  if (!["tentative", "confirmed"].includes(dateCertainty)) {
    errors.push("Release-date status must be tentative or confirmed.");
  }
  const distributor = text(release.distributor, "Distributor", 2, 160, errors);
  const releaseEvidenceReference = text(
    release.evidenceReference,
    "Release-date evidence reference",
    2,
    240,
    errors,
    false,
  );
  const scheduleNotes = text(
    release.scheduleNotes,
    "Release schedule notes",
    2,
    1200,
    errors,
    false,
  );
  const schedule = Array.isArray(release.schedule) ? release.schedule : [];
  if (schedule.length > 30) errors.push("A release schedule may contain at most 30 entries.");
  const normalizedSchedule = schedule.slice(0, 30).map((item, index) => {
    const row = isRecord(item) ? item : {};
    const market = text(row.market, `Schedule entry ${index + 1} market`, 2, 120, errors);
    const date = row.date;
    if (parseCalendarDate(date) === null) {
      errors.push(`Schedule entry ${index + 1} must have a valid date.`);
    }
    const format = text(row.format, `Schedule entry ${index + 1} format`, 2, 60, errors);
    return { market, date, format };
  });

  const history = text(payload.collectionHistory, "Collection/revenue history", 2, 1600, errors);
  const streams = Array.isArray(payload.revenueStreams) ? payload.revenueStreams : [];
  if (streams.length < 1 || streams.length > 30) {
    errors.push("Provide between 1 and 30 revenue stream entries.");
  }
  const usedReferences = new Set();
  const usedEvidenceReferences = new Set();
  const usedStreamFingerprints = new Set();
  const normalizedStreams = streams.slice(0, 30).map((item, index) => {
    const row = isRecord(item) ? item : {};
    const label = `Revenue entry ${index + 1}`;
    const category = row.category;
    if (!allowedCategories.has(category)) errors.push(`${label} has an unsupported revenue category.`);
    const classification = row.classification;
    if (!allowedClassifications.has(classification)) errors.push(`${label} has an unsupported classification.`);
    const currency = row.currency;
    if (!allowedCurrencies.has(currency)) errors.push(`${label} has an unsupported currency.`);
    const forecastAllowsZero = classification === "forecast";
    const grossAmount = amount(
      row.grossAmount,
      `${label} gross amount`,
      errors,
      forecastAllowsZero,
    );
    const producerShareAmount = amount(
      row.producerShareAmount,
      `${label} producer share`,
      errors,
      forecastAllowsZero,
    );
    const deductionsAmount = amount(row.deductionsAmount, `${label} deductions`, errors, true);
    if (producerShareAmount > grossAmount) errors.push(`${label} producer share cannot exceed gross amount.`);
    if (deductionsAmount > producerShareAmount) errors.push(`${label} deductions cannot exceed the producer share.`);
    const agreementReference = text(row.agreementReference, `${label} agreement reference`, 2, 120, errors);
    const normalizedReference = agreementReference.toLocaleLowerCase();
    if (normalizedReference && usedReferences.has(normalizedReference)) {
      errors.push("Revenue agreement references must be unique within the application.");
    }
    usedReferences.add(normalizedReference);
    const counterparty = text(row.counterparty, `${label} counterparty`, 2, 160, errors);
    const streamTerritory = text(row.territory, `${label} territory`, 2, 120, errors);
    const evidenceReference = text(row.evidenceReference, `${label} evidence reference`, 2, 240, errors, false);
    const normalizedEvidenceReference = evidenceReference.toLocaleLowerCase();
    if (
      normalizedEvidenceReference &&
      usedEvidenceReferences.has(normalizedEvidenceReference)
    ) {
      errors.push("Revenue evidence references must be unique within the application.");
    }
    if (normalizedEvidenceReference) {
      usedEvidenceReferences.add(normalizedEvidenceReference);
    }
    const streamFingerprint = [
      category,
      classification,
      currency,
      grossAmount,
      producerShareAmount,
      deductionsAmount,
      agreementReference.toLocaleLowerCase(),
      counterparty.toLocaleLowerCase(),
      streamTerritory.toLocaleLowerCase(),
    ].join("|");
    if (usedStreamFingerprints.has(streamFingerprint)) {
      errors.push(`${label} duplicates another revenue stream entry.`);
    }
    usedStreamFingerprints.add(streamFingerprint);
    const normalized = {
      category,
      classification,
      currency,
      grossAmount,
      producerShareAmount,
      deductionsAmount,
      agreementReference,
      counterparty,
      territory: streamTerritory,
      evidenceReference,
    };
    return {
      ...normalized,
      declaredNetProducerRevenue: calculateProducerNetRevenue(normalized),
      benchmarkEligible: false,
      acceptanceStatus: "pending_human_review",
      verificationStatus: "not_verified",
      reviewerEligibility: "pending_human_verification",
    };
  });
  const totalINRContractedNetRevenue = normalizedStreams.reduce(
    (total, stream) =>
      stream.currency === "INR" && stream.classification === "contracted"
        ? total + stream.declaredNetProducerRevenue
        : total,
    0,
  );
  if (!Number.isSafeInteger(totalINRContractedNetRevenue)) {
    errors.push("Total self-declared INR contracted revenue exceeds the supported amount range.");
  }
  const documentReferences = Array.isArray(payload.documentReferences)
    ? payload.documentReferences
    : [];
  const allowedDocumentIds = new Set(
    boxOfficeConfig.requiredDocuments.map(({ id }) => id),
  );
  if (documentReferences.length > boxOfficeConfig.requiredDocuments.length) {
    errors.push("Too many document references were provided.");
  }
  const normalizedDocumentReferences = documentReferences.map((item) => {
    const row = isRecord(item) ? item : {};
    if (!allowedDocumentIds.has(row.documentId)) {
      errors.push("Document checklist reference is invalid.");
    }
    return {
      documentId: row.documentId,
      evidenceReference: text(
        row.evidenceReference,
        "Document reference",
        2,
        240,
        errors,
      ),
    };
  });
  if (
    new Set(normalizedDocumentReferences.map(({ documentId }) => documentId)).size !==
    normalizedDocumentReferences.length
  ) {
    errors.push("Each document checklist item may have only one reference.");
  }
  const consentErrors = validateBoxOfficeConsent(payload);
  errors.push(...consentErrors);

  const submissionId = payload.submissionId;
  if (
    typeof submissionId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId)
  ) {
    errors.push("Application submission identifier must be a UUID.");
  }
  return {
    errors,
    value: errors.length
      ? undefined
      : {
          submissionId,
          applicant: { name: applicantName, email: applicantEmail, phone: applicantPhone, company, role: applicantRole },
          film: {
            title: filmTitle,
            type: filmType,
            genre,
            language,
            productionCompany,
            directorName,
            producerNames,
            castNames,
            territory,
            productionBudgetRupees,
            productionStatus,
            ownershipInterest,
            financingSummary,
            priorFilmHistory,
          },
          release: {
            theatricalDate: releaseDate,
            dateCertainty,
            distributor,
            evidenceReference: releaseEvidenceReference,
            schedule: normalizedSchedule,
            scheduleNotes,
          },
          collectionHistory: history,
          revenueStreams: normalizedStreams,
          selfDeclaredContractedNetRevenueRupees: totalINRContractedNetRevenue,
          verifiedEligibleRevenueRupees: null,
          applicationConfigVersion: boxOfficeConfig.version,
          termsVersion: boxOfficeConfig.termsVersion,
          deadlines: getApplicationDeadlines(releaseDate),
          documentReferences: normalizedDocumentReferences,
        },
  };
}

export function createDocumentChecklist() {
  return boxOfficeConfig.requiredDocuments.map((document) => ({
    ...document,
    status: "not_submitted",
    evidenceReference: null,
    reviewedAt: null,
    reviewerNote: null,
  }));
}

export function createApplicationDocumentChecklist(references = []) {
  const checklist = createDocumentChecklist();
  for (const reference of references) {
    const item = checklist.find(({ id }) => id === reference.documentId);
    if (!item) continue;
    item.status = "submitted";
    item.evidenceReference = reference.evidenceReference;
  }
  return checklist;
}

export function setDocumentReview(checklist, documentId, status, note, reviewerId, now = new Date()) {
  if (!allowedDocumentStates.has(status) || status === "not_submitted" || status === "submitted") {
    throw new Error("Reviewer document status is invalid.");
  }
  const index = checklist.findIndex((document) => document.id === documentId);
  if (index === -1) throw new Error("Document checklist item was not found.");
  if (checklist[index].status === "not_submitted") {
    throw new Error("A document must be submitted before it can be reviewed.");
  }
  const updated = [...checklist];
  updated[index] = {
    ...updated[index],
    status,
    reviewedAt: now.toISOString(),
    reviewerNote: typeof note === "string" ? note.slice(0, 1000) : "",
    reviewerId,
  };
  return updated;
}

export function classifyReleaseDateChange(previousDate, proposedDate) {
  const previous = parseCalendarDate(previousDate);
  const proposed = parseCalendarDate(proposedDate);
  const today = Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate(),
  );
  if (previous === null || proposed === null || proposed === previous || proposed <= today) {
    return null;
  }
  const changeDays = Math.round((proposed - previous) / DAY_IN_MS);
  return {
    type: changeDays > 0 ? "postponement" : "advance",
    changeDays: Math.abs(changeDays),
    previousDate,
    proposedDate,
    documentDeadlines: getApplicationDeadlines(previousDate),
    proposedDocumentDeadlines: getApplicationDeadlines(proposedDate),
    requiresHumanReview: true,
  };
}

export function findReleaseConflicts(applications, candidate) {
  const date = parseCalendarDate(candidate.release.theatricalDate);
  if (date === null) return [];
  const windowMs = boxOfficeConfig.releaseConflictWindowDays * DAY_IN_MS;
  return applications
    .filter((application) => {
      if (application.status === "withdrawn" || application.status === "declined") return false;
      if (
        application.film.territory.trim().toLocaleLowerCase() !==
        candidate.film.territory.trim().toLocaleLowerCase()
      ) return false;
      const existing = parseCalendarDate(application.release.theatricalDate);
      return existing !== null && Math.abs(existing - date) <= windowMs;
    })
    .map((application) => ({
      applicationId: application.id,
      date: application.release.theatricalDate,
      territory: application.film.territory,
    }));
}

export function assessApplicationReviewFlags(application, conflictCount = 0) {
  const flags = [];
  const contractedRevenue = application.selfDeclaredContractedNetRevenueRupees;
  if (contractedRevenue < application.film.productionBudgetRupees) {
    const difference = application.film.productionBudgetRupees - contractedRevenue;
    const percentage = (difference / application.film.productionBudgetRupees) * 100;
    if (percentage >= boxOfficeConfig.materialBudgetChangePercentage) {
      flags.push({
        code: "budget_revenue_gap",
        details: "Self-declared contracted INR producer revenue is below the declared production budget.",
        differenceRupees: difference,
        differencePercentage: Number(percentage.toFixed(2)),
        reviewOnly: true,
      });
    }
  }
  if (application.release.dateCertainty !== "confirmed") {
    flags.push({ code: "tentative_release_date", details: "Release date is tentative; confirmation requires human review.", reviewOnly: true });
  }
  const missingCurrencyConversion = application.revenueStreams.some(
    (stream) => stream.currency !== "INR" && stream.classification === "contracted",
  );
  if (missingCurrencyConversion) {
    flags.push({ code: "currency_conversion_unconfigured", details: "Non-INR revenue is excluded from INR totals because no conversion rule is configured.", reviewOnly: true });
  }
  if (conflictCount > 0) {
    flags.push({ code: "release_schedule_conflict", details: "Other active applications have a proposed release in the same territory within the configured planning window.", count: conflictCount, reviewOnly: true });
  }
  const daysUntilRelease = Math.floor(
    (parseCalendarDate(application.release.theatricalDate) -
      Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())) /
      DAY_IN_MS,
  );
  if (daysUntilRelease < boxOfficeConfig.deadlineRules.documentDaysBeforeRelease) {
    flags.push({ code: "document_deadline_window", details: "Proposed release is inside the configured academic document planning window.", reviewOnly: true });
  }
  return flags;
}

export function appendAuditEvent(application, type, actorId, details, now = new Date()) {
  const events = application.auditEvents ?? [];
  const previousHash = events.at(-1)?.hash ?? "0".repeat(64);
  const event = {
    id: randomUUID(),
    type,
    actorId,
    occurredAt: now.toISOString(),
    details,
    previousHash,
  };
  event.hash = createHash("sha256")
    .update(`${previousHash}:${JSON.stringify(event)}`)
    .digest("hex");
  return [...events, event];
}

export function canIssuePolicy({ status, paymentStatus, approvedTerms }) {
  return Boolean(
    status === "approved_for_issuance" &&
    paymentStatus === "settled_by_configured_provider" &&
    isRecord(approvedTerms) &&
    approvedTerms.underwriterId &&
    approvedTerms.termsVersion
  );
}

export function isUnderwriter(user) {
  return Boolean(user && ["reviewer", "underwriter", "admin"].includes(user.role));
}

export function isValidStatus(status) {
  return allowedStatuses.has(status);
}

export const boxOfficePublicConfig = {
  ...boxOfficeConfig,
  requiredDocuments: boxOfficeConfig.requiredDocuments.map(({ id, label, mandatory }) => ({
    id,
    label,
    mandatory,
  })),
};
