import test from "node:test";
import assert from "node:assert/strict";
import { boxOfficeConfig } from "../../frontend/src/coverageData.js";
import { calculateRiskBasedPremium } from "../src/premiumCalculation.js";

function assessedRisk(overrides = {}) {
  return {
    id: "RISK-2026-TEST",
    applicationId: "BO-2026-TEST",
    reviewerId: "reviewer-test",
    assessmentStatus: "ASSESSED",
    riskScore: 35,
    riskCategory: "moderate",
    assessmentTimestamp: "2026-11-03T12:00:00.000Z",
    ...overrides,
  };
}

function calculate(approvedProductionBudgetRupees, riskAssessment = assessedRisk(), configuration) {
  return calculateRiskBasedPremium({
    approvedProductionBudgetRupees,
    riskAssessment,
    ...(configuration ? { configuration } : {}),
  });
}

test("₹100 crore moderate-risk budget produces a complete premium breakdown", () => {
  const result = calculate(10_000_000_000);

  assert.equal(result.status, "illustrative_only");
  assert.equal(result.approvedProductionBudgetRupees, 10_000_000_000);
  assert.equal(result.revenueThresholdRupees, 4_900_000_000);
  assert.equal(result.insuredLimitRupees, 2_000_000_000);
  assert.equal(result.basePremiumRate, 0.05);
  assert.equal(result.basePremiumRupees, 500_000_000);
  assert.equal(result.riskLoadingRate, 0.02);
  assert.equal(result.riskLoadingPremiumRupees, 200_000_000);
  assert.equal(result.totalPremiumRupees, 700_000_000);
  assert.equal(result.calculatedPremiumRupees, result.totalPremiumRupees);
  assert.equal(result.currency, "INR");
  assert.equal(
    result.calculationBreakdown.result,
    result.basePremiumRupees + result.riskLoadingPremiumRupees,
  );
  assert.equal(result.riskAssessment.applicationId, "BO-2026-TEST");
  assert.equal(result.riskAssessment.reviewerId, "reviewer-test");
});

test("₹150 crore budget applies the configured threshold, limit, and premium rules", () => {
  const result = calculate(1_500_000_000);

  assert.equal(result.revenueThresholdRupees, 735_000_000);
  assert.equal(result.insuredLimitRupees, 300_000_000);
  assert.equal(result.basePremiumRupees, 75_000_000);
  assert.equal(result.riskLoadingPremiumRupees, 30_000_000);
  assert.equal(result.totalPremiumRupees, 105_000_000);
  assert.equal(result.calculationBreakdown.result, 105_000_000);
});

test("risk-loading rates follow the existing assessed risk category", () => {
  const cases = [
    { riskScore: 10, riskCategory: "low", rate: 0, loading: 0 },
    { riskScore: 35, riskCategory: "moderate", rate: 0.02, loading: 2_000_000 },
    { riskScore: 65, riskCategory: "high", rate: 0.04, loading: 4_000_000 },
  ];
  for (const { riskScore, riskCategory, rate, loading } of cases) {
    const result = calculate(
      100_000_000,
      assessedRisk({ riskScore, riskCategory }),
    );
    assert.equal(result.riskLoadingRate, rate);
    assert.equal(result.riskLoadingPremiumRupees, loading);
    assert.equal(result.totalPremiumRupees, result.basePremiumRupees + loading);
  }
});

test("percentage calculations handle the smallest supported budget and round to whole rupees", () => {
  const result = calculate(101);
  assert.equal(result.revenueThresholdRupees, 49);
  assert.equal(result.insuredLimitRupees, 20);
  assert.equal(result.basePremiumRupees, 5);
  assert.equal(result.riskLoadingPremiumRupees, 2);
  assert.equal(result.totalPremiumRupees, 7);
});

test("premium calculation rejects missing, non-positive, fractional, and unsafe budgets", () => {
  for (const approvedProductionBudgetRupees of [
    undefined,
    null,
    0,
    -1,
    1.5,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    assert.throws(
      () => calculate(approvedProductionBudgetRupees),
      (error) =>
        error.status === 422 ||
        /outside the supported whole-rupee range/.test(error.message),
    );
  }
});

test("premium calculation validates configured rates and currency", () => {
  for (const configuration of [
    { ...boxOfficeConfig.riskBasedPremium, baseRate: 0 },
    { ...boxOfficeConfig.riskBasedPremium, baseRate: 1.01 },
    { ...boxOfficeConfig.riskBasedPremium, revenueThresholdRate: 1 },
    { ...boxOfficeConfig.riskBasedPremium, insuredLimitRate: 0 },
    {
      ...boxOfficeConfig.riskBasedPremium,
      riskLoadingRates: {
        ...boxOfficeConfig.riskBasedPremium.riskLoadingRates,
        moderate: Number.NaN,
      },
    },
    { ...boxOfficeConfig.riskBasedPremium, currency: "USD" },
  ]) {
    assert.throws(
      () => calculate(100_000, assessedRisk(), configuration),
      /configuration is invalid/,
    );
  }
});

test("missing and insufficient risk assessments never produce a premium", () => {
  for (const riskAssessment of [
    null,
    assessedRisk({
      assessmentStatus: "INSUFFICIENT_DATA",
      riskScore: null,
      riskCategory: null,
    }),
    assessedRisk({ riskScore: null, riskCategory: null }),
  ]) {
    assert.throws(
      () => calculate(100_000, riskAssessment),
      (error) => error.status === 409,
    );
  }
});

test("risk assessment must be valid, saved, timestamped, and category-consistent", () => {
  for (const riskAssessment of [
    assessedRisk({ assessmentStatus: "PENDING" }),
    assessedRisk({ riskScore: -1 }),
    assessedRisk({ riskScore: 101 }),
    assessedRisk({ riskScore: 10, riskCategory: "moderate" }),
    assessedRisk({ applicationId: "" }),
    assessedRisk({ reviewerId: "" }),
    assessedRisk({ assessmentTimestamp: "not-a-date" }),
  ]) {
    assert.throws(
      () => calculate(100_000, riskAssessment),
      (error) => error.status === 409,
    );
  }
});

test("identical inputs and configuration produce the same financial breakdown", () => {
  const first = calculate(50_000_000);
  const second = calculate(50_000_000);

  assert.equal(first.totalPremiumRupees, second.totalPremiumRupees);
  assert.deepEqual(first.inputs, second.inputs);
  assert.deepEqual(first.calculationBreakdown, second.calculationBreakdown);
});
