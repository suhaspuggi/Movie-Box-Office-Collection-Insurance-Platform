import test from "node:test";
import assert from "node:assert/strict";
import { boxOfficeConfig } from "../../frontend/src/coverageData.js";
import { calculateRiskBasedPremium } from "../src/premiumCalculation.js";

function assessedRisk(overrides = {}) {
  return {
    applicationId: "BO-2026-TEST",
    assessmentStatus: "ASSESSED",
    riskScore: 35,
    riskCategory: "moderate",
    assessmentTimestamp: "2026-11-03T12:00:00.000Z",
    ...overrides,
  };
}

test("risk-based premium applies insured limit, configured base rate, and assessment multiplier", () => {
  const result = calculateRiskBasedPremium({
    insuredLimitRupees: 100000000,
    riskAssessment: assessedRisk(),
  });

  assert.equal(result.status, "illustrative_only");
  assert.equal(result.calculatedPremiumRupees, 10000000);
  assert.equal(result.currency, "INR");
  assert.deepEqual(result.inputs, {
    insuredLimitRupees: 100000000,
    baseRate: 0.08,
    riskMultiplier: 1.25,
    riskCategory: "moderate",
  });
  assert.equal(result.calculationBreakdown.substitutedFormula, "100000000 × 0.08 × 1.25");
});

test("risk-based premium rejects missing, invalid, and over-maximum insured limits", () => {
  for (const insuredLimitRupees of [undefined, null, 0, -1, 1.5, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => calculateRiskBasedPremium({
        insuredLimitRupees,
        riskAssessment: assessedRisk(),
      }),
      /Insured limit/,
    );
  }
  assert.throws(
    () => calculateRiskBasedPremium({
      insuredLimitRupees: boxOfficeConfig.riskBasedPremium.maximumInsuredLimitRupees + 1,
      riskAssessment: assessedRisk(),
    }),
    /Insured limit/,
  );
});

test("risk-based premium accepts the configured maximum insured limit", () => {
  const maximum = boxOfficeConfig.riskBasedPremium.maximumInsuredLimitRupees;
  const result = calculateRiskBasedPremium({
    insuredLimitRupees: maximum,
    riskAssessment: assessedRisk({ riskScore: 65, riskCategory: "high" }),
  });

  assert.equal(result.inputs.insuredLimitRupees, maximum);
  assert.equal(result.calculatedPremiumRupees, 120000000);
});

test("risk-based premium rejects invalid base rates, risk multipliers, and mismatched risk categories", () => {
  for (const baseRate of [0, -0.01, 1.01, Number.NaN]) {
    assert.throws(
      () => calculateRiskBasedPremium({
        insuredLimitRupees: 100000,
        riskAssessment: assessedRisk(),
        configuration: {
          ...boxOfficeConfig.riskBasedPremium,
          baseRate,
        },
      }),
      /configuration is invalid/,
    );
  }
  for (const riskMultiplier of [0, -1, 10.1, Number.NaN]) {
    assert.throws(
      () => calculateRiskBasedPremium({
        insuredLimitRupees: 100000,
        riskAssessment: assessedRisk(),
        configuration: {
          ...boxOfficeConfig.riskBasedPremium,
          riskMultipliers: {
            ...boxOfficeConfig.riskBasedPremium.riskMultipliers,
            moderate: riskMultiplier,
          },
        },
      }),
      /configuration is invalid/,
    );
  }
  assert.throws(
    () => calculateRiskBasedPremium({
      insuredLimitRupees: 100000,
      riskAssessment: assessedRisk({ riskCategory: "low" }),
    }),
    /Risk category must match/,
  );
});

test("insufficient-data and null-score assessments never produce a premium", () => {
  for (const riskAssessment of [
    assessedRisk({
      assessmentStatus: "INSUFFICIENT_DATA",
      riskScore: null,
      riskCategory: null,
    }),
    assessedRisk({ riskScore: null, riskCategory: null }),
  ]) {
    const result = calculateRiskBasedPremium({
      insuredLimitRupees: 100000,
      riskAssessment,
    });

    assert.equal(result.status, "insufficient_data");
    assert.equal(result.calculatedPremiumRupees, null);
    assert.match(result.message, /usable risk evidence is required/i);
  }
});

test("assessed score must be valid and its category must match the risk result", () => {
  assert.throws(
    () => calculateRiskBasedPremium({
      insuredLimitRupees: 100000,
      riskAssessment: assessedRisk({ riskScore: -1 }),
    }),
    /from 0 to 100/,
  );
  assert.throws(
    () => calculateRiskBasedPremium({
      insuredLimitRupees: 100000,
      riskAssessment: assessedRisk({ assessmentStatus: "PENDING" }),
    }),
    /must be ASSESSED/,
  );
});

test("premium uses INR and rounds consistently to the configured two decimal places", () => {
  const configuration = {
    ...boxOfficeConfig.riskBasedPremium,
    baseRate: 0.000001,
    riskMultipliers: {
      ...boxOfficeConfig.riskBasedPremium.riskMultipliers,
      moderate: 1.333,
    },
  };
  const result = calculateRiskBasedPremium({
    insuredLimitRupees: 1234567,
    riskAssessment: assessedRisk(),
    configuration,
  });

  assert.equal(result.currency, "INR");
  assert.equal(result.calculatedPremiumRupees, 1.65);
  assert.match(result.calculationBreakdown.rounding, /2 decimal places in INR/);
  assert.throws(
    () => calculateRiskBasedPremium({
      insuredLimitRupees: 100000,
      riskAssessment: assessedRisk(),
      configuration: { ...configuration, currency: "USD" },
    }),
    /configuration is invalid/,
  );
});

test("identical inputs and configuration produce the same premium", () => {
  const input = {
    insuredLimitRupees: 50000000,
    riskAssessment: assessedRisk({ riskScore: 65, riskCategory: "high" }),
  };
  const first = calculateRiskBasedPremium(input);
  const second = calculateRiskBasedPremium(input);

  assert.equal(first.calculatedPremiumRupees, second.calculatedPremiumRupees);
  assert.deepEqual(first.inputs, second.inputs);
  assert.deepEqual(first.configurationVersion, second.configurationVersion);
});
