import test from "node:test";
import assert from "node:assert/strict";
import { boxOfficeConfig } from "../../frontend/src/coverageData.js";
import {
  createApplicationRiskAnalysisInput,
  createCommercialRiskInput,
} from "../../frontend/src/riskAnalysisRequest.js";

function application(overrides = {}) {
  return {
    film: {
      productionBudgetRupees: 12000000,
      language: "Hindi",
      genre: "Drama",
    },
    verifiedEligibleRevenueRupees: 6500000,
    revenueStreams: [
      {
        category: "theatrical_distribution",
        classification: "contracted",
        currency: "INR",
        acceptanceStatus: "accepted",
        verificationStatus: "verified",
        evidenceReference: "settlement-evidence-1",
      },
      {
        category: "ott_streaming",
        classification: "contracted",
        currency: "USD",
        acceptanceStatus: "accepted",
        verificationStatus: "verified",
        evidenceReference: "ott-evidence-2",
      },
      {
        category: "theatrical_distribution",
        classification: "contracted",
        currency: "INR",
        acceptanceStatus: "pending_human_review",
        verificationStatus: "not_verified",
        evidenceReference: "pending-evidence",
      },
    ],
    ...overrides,
  };
}

test("application risk input uses verified eligible revenue and saved evidence only", () => {
  const input = createApplicationRiskAnalysisInput(
    application(),
    boxOfficeConfig.calculation,
  );

  assert.deepEqual(input, {
    productionBudget: 12000000,
    budgetCurrency: "INR",
    revenueVerificationStatus: "verified",
    language: "Hindi",
    genres: ["Drama"],
    eligibleRevenue: 6500000,
    revenueCurrency: "INR",
    revenueSource: "settlement-evidence-1",
  });
});

test("application risk input omits declared revenue when no verified eligible evidence exists", () => {
  const input = createApplicationRiskAnalysisInput(
    application({
      verifiedEligibleRevenueRupees: null,
      revenueStreams: [
        {
          category: "theatrical_distribution",
          classification: "contracted",
          currency: "INR",
          acceptanceStatus: "pending_human_review",
          verificationStatus: "not_verified",
          evidenceReference: "applicant-declared-evidence",
        },
      ],
    }),
    boxOfficeConfig.calculation,
  );

  assert.equal(input.revenueVerificationStatus, "unverified");
  assert.equal("eligibleRevenue" in input, false);
  assert.equal("revenueSource" in input, false);
});

test("application risk input validates saved budget and calculation configuration", () => {
  assert.throws(
    () =>
      createApplicationRiskAnalysisInput(
        application({
          film: { ...application().film, productionBudgetRupees: "12000000" },
        }),
        boxOfficeConfig.calculation,
      ),
    /valid production budget/,
  );
  assert.throws(
    () => createApplicationRiskAnalysisInput(application(), {}),
    /calculation configuration is unavailable/,
  );
});

test("commercial risk request uses the selected saved application ID and confirmed matches only", () => {
  const savedApplication = {
    id: "BO-2027-TEST",
    film: {
      title: "North Star",
      productionBudgetRupees: 12000000,
      language: "Hindi",
      genre: "Drama",
      directorName: "Rishab Shetty",
      productionCompany: "Hombale Films",
    },
    release: { theatricalDate: "2027-06-15" },
  };
  const request = createCommercialRiskInput(
    savedApplication,
    [{
      role: "director",
      name: "Rishab Shetty",
      tmdbPersonId: 123,
    }],
    [{ id: 456 }],
    { name: "Hombale Films", tmdbCompanyId: 4567 },
  );
  assert.deepEqual(request.commercialRisk, {
    applicationId: "BO-2027-TEST",
    directorExperienceStatus: "UNKNOWN",
    people: [{
      role: "director",
      name: "Rishab Shetty",
      tmdbPersonId: 123,
      confirmed: true,
    }],
    comparableMovieIds: [456],
    productionCompany: {
      name: "Hombale Films",
      tmdbCompanyId: 4567,
      confirmed: true,
    },
  });
  assert.equal(request.commercialRisk.applicationId, savedApplication.id);
  assert.equal("application" in request.commercialRisk, false);
});
