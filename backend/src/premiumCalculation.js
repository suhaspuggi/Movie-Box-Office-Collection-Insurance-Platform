import { boxOfficeConfig } from "../../frontend/src/coverageData.js";
import { classifyCommercialRiskCategory } from "./riskAnalysis.js";

const insufficientDataMessage =
  "Usable risk evidence is required before an illustrative premium can be calculated.";

function premiumUnavailable(message) {
  return Object.assign(new Error(message), { status: 409 });
}

function assertPremiumConfiguration(configuration) {
  const rates = configuration?.riskLoadingRates;
  if (
    !configuration ||
    typeof configuration.version !== "string" ||
    !configuration.version.trim() ||
    configuration.status !== "illustrative_only" ||
    configuration.currency !== "INR" ||
    !Number.isFinite(configuration.revenueThresholdRate) ||
    configuration.revenueThresholdRate <= 0 ||
    configuration.revenueThresholdRate >= 1 ||
    !Number.isFinite(configuration.insuredLimitRate) ||
    configuration.insuredLimitRate <= 0 ||
    configuration.insuredLimitRate >= 1 ||
    !Number.isFinite(configuration.baseRate) ||
    configuration.baseRate <= 0 ||
    configuration.baseRate > 1 ||
    !rates ||
    !["low", "moderate", "high"].every(
      (category) =>
        Number.isFinite(rates[category]) &&
        rates[category] >= 0 &&
        rates[category] <= 1,
    ) ||
    !Array.isArray(configuration.assumptions)
  ) {
    throw new TypeError("Risk-based premium configuration is invalid.");
  }
}

function validateRiskAssessment(riskAssessment) {
  if (
    !riskAssessment ||
    typeof riskAssessment !== "object" ||
    Array.isArray(riskAssessment)
  ) {
    throw premiumUnavailable(
      "A saved risk assessment is required before a premium can be calculated.",
    );
  }
  if (riskAssessment.assessmentStatus === "INSUFFICIENT_DATA") {
    throw premiumUnavailable(insufficientDataMessage);
  }
  if (riskAssessment.assessmentStatus !== "ASSESSED") {
    throw premiumUnavailable(
      "The saved risk assessment is invalid or incomplete. Run a valid risk assessment before calculating a premium.",
    );
  }
  if (
    typeof riskAssessment.applicationId !== "string" ||
    !riskAssessment.applicationId.trim() ||
    typeof riskAssessment.id !== "string" ||
    !riskAssessment.id.trim() ||
    typeof riskAssessment.reviewerId !== "string" ||
    !riskAssessment.reviewerId.trim() ||
    typeof riskAssessment.assessmentTimestamp !== "string" ||
    !Number.isFinite(Date.parse(riskAssessment.assessmentTimestamp)) ||
    new Date(riskAssessment.assessmentTimestamp).toISOString() !==
      riskAssessment.assessmentTimestamp
  ) {
    throw premiumUnavailable(
      "The saved risk assessment is invalid or incomplete. Run a valid risk assessment before calculating a premium.",
    );
  }
  if (riskAssessment.riskScore === null) {
    throw premiumUnavailable(insufficientDataMessage);
  }
  if (
    !Number.isFinite(riskAssessment.riskScore) ||
    riskAssessment.riskScore < 0 ||
    riskAssessment.riskScore > 100
  ) {
    throw premiumUnavailable(
      "The saved risk assessment is invalid or incomplete. Run a valid risk assessment before calculating a premium.",
    );
  }
  const expectedCategory = classifyCommercialRiskCategory(riskAssessment.riskScore);
  if (riskAssessment.riskCategory !== expectedCategory) {
    throw premiumUnavailable(
      "The saved risk assessment is invalid or inconsistent. Run a valid risk assessment before calculating a premium.",
    );
  }
}

export function calculateRiskBasedPremium({
  approvedProductionBudgetRupees,
  riskAssessment,
  configuration = boxOfficeConfig.riskBasedPremium,
}) {
  assertPremiumConfiguration(configuration);
  if (
    !Number.isSafeInteger(approvedProductionBudgetRupees) ||
    approvedProductionBudgetRupees <= 0
  ) {
    throw Object.assign(
      new TypeError("Approved production budget must be a positive whole-rupee amount."),
      { status: 422 },
    );
  }
  validateRiskAssessment(riskAssessment);

  const revenueThresholdRupees = Math.round(
    approvedProductionBudgetRupees * configuration.revenueThresholdRate,
  );
  const insuredLimitRupees = Math.round(
    approvedProductionBudgetRupees * configuration.insuredLimitRate,
  );
  const riskLoadingRate = configuration.riskLoadingRates[riskAssessment.riskCategory];
  const basePremiumRupees = Math.round(
    approvedProductionBudgetRupees * configuration.baseRate,
  );
  const riskLoadingPremiumRupees = Math.round(
    approvedProductionBudgetRupees * riskLoadingRate,
  );
  const totalPremiumRupees = basePremiumRupees + riskLoadingPremiumRupees;
  const amounts = [
    revenueThresholdRupees,
    insuredLimitRupees,
    basePremiumRupees,
    riskLoadingPremiumRupees,
    totalPremiumRupees,
  ];
  if (!amounts.every(Number.isSafeInteger)) {
    throw new TypeError("Calculated financial amount is outside the supported whole-rupee range.");
  }

  const riskAssessmentSnapshot = {
    id: riskAssessment.id,
    applicationId: riskAssessment.applicationId,
    assessmentStatus: riskAssessment.assessmentStatus,
    riskScore: riskAssessment.riskScore,
    riskCategory: riskAssessment.riskCategory,
    assessmentTimestamp: riskAssessment.assessmentTimestamp,
    reviewerId: riskAssessment.reviewerId,
  };
  const calculationBreakdown = {
    formula:
      "Total Premium = (Approved Production Budget × Base Premium Rate) + (Approved Production Budget × Risk Loading Rate)",
    revenueThresholdFormula:
      "Approved Production Budget × Revenue Threshold Rate",
    insuredLimitFormula: "Approved Production Budget × Insured Limit Rate",
    basePremiumFormula: "Approved Production Budget × Base Premium Rate",
    riskLoadingFormula: "Approved Production Budget × Risk Loading Rate",
    substitutedFormula:
      `(${approvedProductionBudgetRupees} × ${configuration.baseRate}) + (${approvedProductionBudgetRupees} × ${riskLoadingRate})`,
    rounding: `Each INR amount is rounded to the nearest whole rupee.`,
    result: totalPremiumRupees,
  };

  return {
    status: "illustrative_only",
    assessmentStatus: "ASSESSED",
    approvedProductionBudgetRupees,
    revenueThresholdRupees,
    insuredLimitRupees,
    basePremiumRate: configuration.baseRate,
    basePremiumRupees,
    riskLoadingRate,
    riskLoadingPremiumRupees,
    totalPremiumRupees,
    calculatedPremiumRupees: totalPremiumRupees,
    estimatedPremiumRupees: totalPremiumRupees,
    configurationStatus: configuration.status,
    calculationConfigurationVersion: configuration.version,
    currency: configuration.currency,
    configurationVersion: configuration.version,
    riskAssessment: riskAssessmentSnapshot,
    inputs: {
      approvedProductionBudgetRupees,
      revenueThresholdRate: configuration.revenueThresholdRate,
      insuredLimitRate: configuration.insuredLimitRate,
      baseRate: configuration.baseRate,
      riskLoadingRate,
      riskCategory: riskAssessment.riskCategory,
    },
    calculationBreakdown,
    assumptions: [...configuration.assumptions],
  };
}
