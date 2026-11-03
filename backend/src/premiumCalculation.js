import { boxOfficeConfig } from "../../frontend/src/coverageData.js";
import { classifyCommercialRiskCategory } from "./riskAnalysis.js";

const insufficientDataMessage =
  "Usable risk evidence is required before an illustrative premium can be calculated.";

function assertPremiumConfiguration(configuration) {
  const multipliers = configuration?.riskMultipliers;
  if (
    !configuration ||
    typeof configuration.version !== "string" ||
    !configuration.version.trim() ||
    configuration.status !== "illustrative_only" ||
    configuration.currency !== "INR" ||
    !Number.isFinite(configuration.baseRate) ||
    configuration.baseRate <= 0 ||
    configuration.baseRate > 1 ||
    !Number.isSafeInteger(configuration.maximumInsuredLimitRupees) ||
    configuration.maximumInsuredLimitRupees <= 0 ||
    !Number.isSafeInteger(configuration.decimalPlaces) ||
    configuration.decimalPlaces < 0 ||
    configuration.decimalPlaces > 2 ||
    !multipliers ||
    !["low", "moderate", "high"].every(
      (category) =>
        Number.isFinite(multipliers[category]) &&
        multipliers[category] > 0 &&
        multipliers[category] <= 10,
    ) ||
    !Array.isArray(configuration.assumptions)
  ) {
    throw new TypeError("Risk-based premium configuration is invalid.");
  }
}

export function calculateRiskBasedPremium({
  insuredLimitRupees,
  riskAssessment,
  configuration = boxOfficeConfig.riskBasedPremium,
}) {
  assertPremiumConfiguration(configuration);
  if (
    !Number.isSafeInteger(insuredLimitRupees) ||
    insuredLimitRupees <= 0 ||
    insuredLimitRupees > configuration.maximumInsuredLimitRupees
  ) {
    throw new TypeError(
      `Insured limit must be a positive whole-rupee amount no greater than ${configuration.maximumInsuredLimitRupees}.`,
    );
  }
  if (!riskAssessment || typeof riskAssessment !== "object" || Array.isArray(riskAssessment)) {
    throw new TypeError("A risk assessment result is required.");
  }
  if (
    riskAssessment.assessmentStatus === "INSUFFICIENT_DATA" ||
    riskAssessment.riskScore === null
  ) {
    return {
      status: "insufficient_data",
      assessmentStatus: "INSUFFICIENT_DATA",
      calculatedPremiumRupees: null,
      currency: configuration.currency,
      message: insufficientDataMessage,
      configurationVersion: configuration.version,
      assumptions: [...configuration.assumptions],
    };
  }
  if (riskAssessment.assessmentStatus !== "ASSESSED") {
    throw new TypeError("Risk assessment status must be ASSESSED before premium calculation.");
  }
  if (
    !Number.isFinite(riskAssessment.riskScore) ||
    riskAssessment.riskScore < 0 ||
    riskAssessment.riskScore > 100
  ) {
    throw new TypeError("Assessed risk score must be a number from 0 to 100.");
  }
  const expectedCategory = classifyCommercialRiskCategory(riskAssessment.riskScore);
  if (riskAssessment.riskCategory !== expectedCategory) {
    throw new TypeError("Risk category must match the supplied assessed risk score.");
  }

  const riskMultiplier = configuration.riskMultipliers[riskAssessment.riskCategory];
  const unroundedPremium =
    insuredLimitRupees * configuration.baseRate * riskMultiplier;
  const calculatedPremiumRupees = Number(
    unroundedPremium.toFixed(configuration.decimalPlaces),
  );
  if (!Number.isFinite(calculatedPremiumRupees)) {
    throw new TypeError("Calculated premium is outside the supported amount range.");
  }

  return {
    status: "illustrative_only",
    assessmentStatus: "ASSESSED",
    calculatedPremiumRupees,
    estimatedPremiumRupees: calculatedPremiumRupees,
    configurationStatus: configuration.status,
    calculationConfigurationVersion: configuration.version,
    currency: configuration.currency,
    configurationVersion: configuration.version,
    riskAssessment: {
      assessmentStatus: riskAssessment.assessmentStatus,
      riskScore: riskAssessment.riskScore,
      riskCategory: riskAssessment.riskCategory,
      assessmentTimestamp: riskAssessment.assessmentTimestamp,
    },
    inputs: {
      insuredLimitRupees,
      baseRate: configuration.baseRate,
      riskMultiplier,
      riskCategory: riskAssessment.riskCategory,
    },
    calculationBreakdown: {
      formula: "insured limit × base rate × risk multiplier",
      substitutedFormula:
        `${insuredLimitRupees} × ${configuration.baseRate} × ${riskMultiplier}`,
      unroundedPremium,
      rounding: `Rounded to ${configuration.decimalPlaces} decimal places in ${configuration.currency}.`,
      result: calculatedPremiumRupees,
    },
    assumptions: [...configuration.assumptions],
  };
}
