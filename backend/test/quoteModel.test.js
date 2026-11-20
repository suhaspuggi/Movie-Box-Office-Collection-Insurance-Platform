import test from "node:test";
import assert from "node:assert/strict";
import {
  boxOfficeConfig,
  productionPlans,
  requiredAcknowledgements,
  termsVersion,
} from "../../frontend/src/coverageData.js";
import {
  calculatePremiumEstimate,
  publicProductionConfig,
  validateQuoteAcknowledgements,
  validateProductionQuote,
} from "../src/quoteModel.js";

function validInput(overrides = {}) {
  return {
    planSlug: "production-basic",
    applicantName: "Asha Producer",
    applicantEmail: "asha@example.test",
    applicantPhone: "+91 98765 43210",
    productionTitle: "North Star",
    productionCompany: "Example Films",
    productionBudgetRupees: 5000000,
    productionStartDate: "2027-01-10",
    productionEndDate: "2027-02-08",
    productionType: "feature_film",
    shootingLocation: "Mumbai studio",
    locationRisk: "controlled_studio",
    activities: ["standard_filming"],
    equipmentInventory: [
      {
        description: "Camera package",
        ownership: "rented",
        declaredValueRupees: 500000,
      },
    ],
    securityLevel: "documented_controls",
    securitySummary: "Locked storage and sign-in/out inventory records.",
    priorLossHistory: "none",
    priorLossDetails: "",
    requestedEquipmentLimitRupees: 500000,
    requestedExtraExpenseLimitRupees: 100000,
    ...overrides,
  };
}

test("validates a production quote and rates its requested limits", () => {
  const validation = validateProductionQuote(
    validInput(),
    new Date("2026-10-28T00:00:00Z"),
  );
  assert.deepEqual(validation.errors, []);
  const estimate = calculatePremiumEstimate(validation.value);
  assert.equal(estimate.currency, "INR");
  assert.ok(estimate.estimatedPremiumRupees > 0);

  const higherLimitValidation = validateProductionQuote(
    validInput({ requestedEquipmentLimitRupees: 900000 }),
    new Date("2026-10-28T00:00:00Z"),
  );
  assert.deepEqual(higherLimitValidation.errors, []);
  const higherEstimate = calculatePremiumEstimate(higherLimitValidation.value);
  assert.ok(
    higherEstimate.estimatedPremiumRupees > estimate.estimatedPremiumRupees,
  );
});

test("rejects declared values beyond plan limits and underinsured schedules", () => {
  const result = validateProductionQuote(
    validInput({
      equipmentInventory: [
        {
          description: "Camera package",
          ownership: "owned",
          declaredValueRupees: 1100000,
        },
      ],
      requestedEquipmentLimitRupees: 1000000,
    }),
    new Date("2026-10-28T00:00:00Z"),
  );
  assert.ok(result.errors.some((error) => error.includes("exceeds this plan")));
  assert.ok(result.errors.some((error) => error.includes("must cover")));
});

test("requires human review for declared high-risk activities", () => {
  const result = validateProductionQuote(
    validInput({ activities: ["stunts"] }),
    new Date("2026-10-28T00:00:00Z"),
  );
  assert.deepEqual(result.errors, []);
  assert.ok(
    calculatePremiumEstimate(result.value).factors.some(
      (factor) => factor.key === "stunts" && factor.multiplier > 1,
    ),
  );
});

test("validates applicant contact information and preserves equipment identifiers", () => {
  const validation = validateProductionQuote(
    validInput({
      equipmentInventory: [{
        description: "Camera package",
        ownership: "responsible",
        declaredValueRupees: 500000,
        serialNumber: "CAM-2026-001",
        locationSecurity: "Locked equipment room",
      }],
    }),
    new Date("2026-10-28T00:00:00Z"),
  );
  assert.deepEqual(validation.errors, []);
  assert.equal(validation.value.applicantEmail, "asha@example.test");
  assert.equal(validation.value.equipmentInventory[0].serialNumber, "CAM-2026-001");
  assert.equal(validation.value.equipmentInventory[0].ownership, "responsible");

  const invalid = validateProductionQuote(
    validInput({ applicantEmail: "not-an-email", applicantPhone: "x" }),
    new Date("2026-10-28T00:00:00Z"),
  );
  assert.ok(invalid.errors.some((error) => error.includes("valid applicant email")));
  assert.ok(invalid.errors.some((error) => error.includes("valid applicant phone")));
});

test("rejects invalid dates and non-whole or unsafe rupee amounts", () => {
  const invalid = validateProductionQuote(
    validInput({
      productionStartDate: "2027-02-30",
      productionEndDate: "2027-01-01",
      productionBudgetRupees: Number.MAX_SAFE_INTEGER + 1,
      equipmentInventory: [{
        description: "Camera package",
        ownership: "owned",
        declaredValueRupees: 100.5,
      }],
    }),
    new Date("2026-10-28T00:00:00Z"),
  );
  assert.ok(invalid.errors.some((error) => error.includes("valid calendar date")));
  assert.ok(invalid.errors.some((error) => error.includes("Production budget")));
  assert.ok(invalid.errors.some((error) => error.includes("declared value")));
});

test("publishes consistent Production limits and separate unconfigured Box Office parameters", () => {
  const config = publicProductionConfig();
  assert.deepEqual(
    config.plans.map(({ tier, equipmentLimitRupees, extraExpenseLimitRupees }) => ({
      tier,
      equipmentLimitRupees,
      extraExpenseLimitRupees,
    })),
    productionPlans.map(({ tier, equipmentLimitRupees, extraExpenseLimitRupees }) => ({
      tier,
      equipmentLimitRupees,
      extraExpenseLimitRupees,
    })),
  );
  assert.equal(config.plans[0].equipmentLimitRupees, 1000000);
  assert.equal(config.plans[0].extraExpenseLimitRupees, 200000);
  assert.equal(boxOfficeConfig.thresholdPercentage, 0.49);
  assert.equal(boxOfficeConfig.budgetShareCapPercentage, 0.2);
  assert.equal(boxOfficeConfig.basePremiumRate, 0.05);
  assert.equal(boxOfficeConfig.productPayoutCapRupees, null);
  assert.equal(boxOfficeConfig.payoutFormula, null);
  assert.equal(boxOfficeConfig.coverageTrigger, null);
  assert.equal(boxOfficeConfig.productName, "CineShield Box Office");
  assert.equal(boxOfficeConfig.calculation.version, "box-office-calculation-academic-v2");
  assert.equal(boxOfficeConfig.calculation.status, "illustrative_only");
  assert.equal(boxOfficeConfig.calculation.premium.baseRate, 0.08);
  assert.equal(boxOfficeConfig.calculation.premium.riskFactor, 1.25);
  assert.equal(boxOfficeConfig.calculation.deductiblePercentage, 0.1);
  assert.ok(Object.values(boxOfficeConfig.calculation.approvals).every((approved) => approved === false));
  assert.equal(boxOfficeConfig.unresolvedTerms.length, 12);
  assert.ok(
    boxOfficeConfig.unresolvedTerms.every((term) =>
      ["meaning", "whyItMatters", "customerAction", "insurerAssessment", "evidence", "ifNotMet", "pending"]
        .every((field) => typeof term[field] === "string" && term[field].length > 0),
    ),
  );
  assert.equal(boxOfficeConfig.hypotheticalExample.acceptedBenchmarkRupees, 150000000);
  assert.equal(boxOfficeConfig.paymentProviderConfigured, false);
});

test("validates the current terms version and every declared acknowledgement", () => {
  const accepted = validateQuoteAcknowledgements({
    termsVersion,
    acknowledgements: requiredAcknowledgements.map(({ id }) => id),
  });
  assert.deepEqual(accepted.errors, []);
  assert.equal(accepted.value.termsVersion, termsVersion);
  assert.equal(accepted.value.acknowledgements.length, requiredAcknowledgements.length);

  assert.ok(
    validateQuoteAcknowledgements({
      termsVersion,
      acknowledgements: [],
    }).errors.some((error) => error.includes("Complete all required")),
  );
  assert.ok(
    validateQuoteAcknowledgements({
      termsVersion: "outdated-version",
      acknowledgements: requiredAcknowledgements.map(({ id }) => id),
    }).errors.some((error) => error.includes("current CineShield terms")),
  );
  assert.ok(
    validateQuoteAcknowledgements({
      termsVersion,
      acknowledgements: ["unknown"],
    }).errors.some((error) => error.includes("valid, unique")),
  );
});
