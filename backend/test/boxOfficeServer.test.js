import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, scryptSync } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { boxOfficeConfig } from "../../frontend/src/coverageData.js";
import {
  boxOfficeApplicationStatusLabel,
  getCustomerFacingBoxOfficeStatus,
  hasOutstandingBoxOfficeClarification,
} from "../../frontend/src/boxOfficeApplicationStatus.js";

const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));
const mockMongoPath = new URL("../test-mocks/mockMongoConnection.js", import.meta.url).href;

test("customer status follows the latest reviewer decision and clarification response", () => {
  const clarifiedThenApproved = {
    status: "additional_information_required",
    reviewDecisions: [
      {
        decision: "needs_clarification",
        occurredAt: "2026-01-01T10:00:00.000Z",
      },
      {
        decision: "approved",
        occurredAt: "2026-01-03T10:00:00.000Z",
      },
      {
        decision: "needs_clarification",
        revenueEntryId: "revenue-entry-1",
        occurredAt: "2026-01-04T10:00:00.000Z",
      },
    ],
    reviewOutcome: {
      decision: "approved",
      occurredAt: "2026-01-03T10:00:00.000Z",
    },
    customerResponses: [],
  };
  assert.equal(
    getCustomerFacingBoxOfficeStatus(clarifiedThenApproved),
    "approved_for_academic_review",
  );
  assert.equal(
    boxOfficeApplicationStatusLabel(
      getCustomerFacingBoxOfficeStatus(clarifiedThenApproved),
    ),
    "Approved for academic review only",
  );
  assert.equal(hasOutstandingBoxOfficeClarification(clarifiedThenApproved), false);

  const rejectedAfterClarification = {
    ...clarifiedThenApproved,
    reviewDecisions: [
      ...clarifiedThenApproved.reviewDecisions,
      {
        decision: "rejected",
        reason: "The submitted evidence did not support the application.",
        occurredAt: "2026-01-05T10:00:00.000Z",
      },
    ],
    reviewOutcome: {
      decision: "rejected",
      reason: "The submitted evidence did not support the application.",
      occurredAt: "2026-01-05T10:00:00.000Z",
    },
  };
  assert.equal(
    getCustomerFacingBoxOfficeStatus(rejectedAfterClarification),
    "rejected_for_academic_review",
  );
  assert.equal(hasOutstandingBoxOfficeClarification(rejectedAfterClarification), false);

  const pendingClarification = {
    status: "additional_information_required",
    reviewOutcome: {
      decision: "needs_clarification",
      occurredAt: "2026-01-03T10:00:00.000Z",
      reason: "Please provide the missing release confirmation.",
    },
    customerResponses: [],
  };
  assert.equal(
    getCustomerFacingBoxOfficeStatus(pendingClarification),
    "additional_information_required",
  );
  assert.equal(hasOutstandingBoxOfficeClarification(pendingClarification), true);

  const respondedClarification = {
    ...pendingClarification,
    status: "customer_response_received",
    customerResponses: [{ submittedAt: "2026-01-04T10:00:00.000Z" }],
  };
  assert.equal(
    getCustomerFacingBoxOfficeStatus(respondedClarification),
    "customer_response_received",
  );
  assert.equal(hasOutstandingBoxOfficeClarification(respondedClarification), false);
});

async function unusedPort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = listener.address();
  await new Promise((resolve, reject) => {
    listener.close((error) => error ? reject(error) : resolve());
  });
  return address.port;
}

async function waitForApi(baseUrl, child) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Quote API exited before startup.");
    try {
      if ((await fetch(`${baseUrl}/api/health`)).ok) return;
    } catch {
      await delay(50);
    }
  }
  throw new Error("Quote API did not become ready.");
}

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
      directorName: "Example Director",
      producerNames: ["Example Producer"],
      castNames: ["Example Actor"],
      territory: "India",
      productionBudgetRupees: 10000000,
      productionStatus: "Post-production",
      ownershipInterest: "The applicant controls the declared film rights.",
      financingSummary: "Financing is disclosed for human review.",
      priorFilmHistory: "One prior release; records are available.",
    },
    release: {
      theatricalDate: "2099-06-15",
      dateCertainty: "confirmed",
      distributor: "Example Distribution",
      evidenceReference: "",
      schedule: [
        { market: "India", date: "2099-06-15", format: "Theatrical" },
      ],
      scheduleNotes: "Other release dates are not yet scheduled.",
    },
    collectionHistory: "Relevant historical collection information.",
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
        evidenceReference: "agreement-index-1",
      },
    ],
    documentReferences: [
      { documentId: "theatrical_distribution", evidenceReference: "secured-index-001" },
    ],
    ...overrides,
  };
}

async function register(baseUrl, email, extra = {}) {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password: "correct horse battery staple",
      ...extra,
    }),
  });
  assert.equal(response.status, 201);
  return {
    user: (await response.json()).user,
    cookie: response.headers.get("set-cookie").split(";")[0],
  };
}

test("Box Office applications are authenticated, consented, owner-scoped and review-gated", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cineshield-box-office-"));
  const port = await unusedPort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataFile = join(directory, "records.json");
  const reviewerPassword = "reviewer test password";
  const reviewerSalt = "reviewer-salt";
  const archivedCalculation = structuredClone(boxOfficeConfig.calculation);
  archivedCalculation.version = "box-office-calculation-archived-test-v1";
  archivedCalculation.premium.baseRate = 0.05;
  await writeFile(dataFile, JSON.stringify({
    version: 1,
    users: [{
      id: "reviewer-account",
      email: "reviewer@example.test",
      role: "reviewer",
      passwordSalt: reviewerSalt,
      passwordHash: scryptSync(reviewerPassword, reviewerSalt, 64).toString("hex"),
      createdAt: new Date().toISOString(),
    }, {
      id: "policyholder-account",
      email: "policyholder@example.test",
      passwordSalt: "policyholder-salt",
      passwordHash: scryptSync("policyholder test password", "policyholder-salt", 64).toString("hex"),
      createdAt: new Date().toISOString(),
    }],
    quotes: [],
    boxOfficeCalculationConfigurations: [{
      version: archivedCalculation.version,
      configuration: archivedCalculation,
      recordedAt: new Date().toISOString(),
    }],
    boxOfficeApplications: [{
      id: "BO-2026-LEGACY",
      ownerId: "reviewer-account",
      status: "withdrawn",
      film: { productionBudgetRupees: 1000000 },
      riskAssessments: [{
        id: "RISK-INSUFFICIENT-TEST",
        applicationId: "BO-2026-LEGACY",
        assessmentStatus: "INSUFFICIENT_DATA",
        riskScore: null,
        riskCategory: null,
        assessmentTimestamp: "2026-11-03T12:00:00.000Z",
        confidenceScore: 0,
        reviewerId: "reviewer-account",
      }],
      revenueStreams: [{
        agreementReference: "LEGACY-AGREEMENT-001",
        declaredNetProducerRevenue: 1200,
      }],
    }, {
      id: "BO-2026-PREMIUM-TEST",
      ownerId: "policyholder-account",
      status: "submitted",
      film: {
        title: "Premium Test Film",
        territory: "India",
        productionBudgetRupees: 1000000000,
      },
      release: { theatricalDate: "2099-12-01" },
      revenueStreams: [{
        id: "PREMIUM-TEST-THEATRICAL",
        category: "theatrical_distribution",
        classification: "contracted",
        currency: "INR",
        grossAmount: 100000000,
        producerShareAmount: 60000000,
        deductionsAmount: 5000000,
        declaredNetProducerRevenue: 55000000,
        agreementReference: "PREMIUM-TEST-AGREEMENT",
        counterparty: "Premium Test Distributor",
        territory: "India",
        evidenceReference: "premium-test-contract",
        acceptanceStatus: "pending_human_review",
        verificationStatus: "not_verified",
      }],
      documents: [],
      auditEvents: [],
      riskAssessments: [{
        id: "RISK-ASSESSED-TEST",
        applicationId: "BO-2026-PREMIUM-TEST",
        assessmentStatus: "ASSESSED",
        riskScore: 35,
        riskCategory: "moderate",
        assessmentTimestamp: "2026-11-03T12:00:00.000Z",
        confidenceScore: 80,
        reviewerId: "reviewer-account",
      }],
      claims: [],
      payment: { status: "not_configured" },
      policy: null,
    }, {
      id: "BO-2026-ISSUED-TEST",
      ownerId: "policyholder-account",
      status: "policy_issued",
      film: { title: "Test Issued Film", territory: "India" },
      release: { theatricalDate: "2026-01-01" },
      revenueStreams: [],
      documents: [],
      auditEvents: [],
      claims: [],
      policy: {
        id: "POL-TEST-001",
        policyNumber: "POL-TEST-001",
        status: "issued",
      },
      payment: { status: "not_configured" },
    }],
  }));
  let child = spawn(process.execPath, ["--import", mockMongoPath, serverPath], {
    env: {
      ...process.env,
      CINESHIELD_STORAGE_MODE: "mongodb",
      HOST: "127.0.0.1",
      PORT: String(port),
      CINESHIELD_DATA_FILE: dataFile,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let startupOutput = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => { startupOutput += chunk; });

  try {
    try {
      await waitForApi(baseUrl, child);
    } catch (error) {
      throw new Error(`${error.message} ${startupOutput}`.trim());
    }
    const configResponse = await fetch(`${baseUrl}/api/box-office/config`);
    const config = await configResponse.json();
    assert.equal(config.termsVersion, boxOfficeConfig.termsVersion);
    assert.equal(config.thresholdPercentage, 0.49);
    assert.equal(config.budgetShareCapPercentage, 0.2);
    assert.equal(config.basePremiumRate, 0.05);
    assert.equal(config.riskBasedPremium.riskLoadingRates.moderate, 0.02);
    assert.equal(config.coverageTrigger, null);
    assert.equal(config.payoutFormula, null);
    assert.equal(config.paymentProviderConfigured, false);
    assert.equal(config.calculation.version, boxOfficeConfig.calculation.version);
    assert.equal(config.calculation.status, "illustrative_only");

    const anonymousDashboard = await fetch(`${baseUrl}/api/customer/dashboard`);
    assert.equal(anonymousDashboard.status, 401);
    const anonymousReviewerQueue = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications`,
    );
    assert.equal(anonymousReviewerQueue.status, 401);

    const anonymous = await fetch(`${baseUrl}/api/box-office/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(applicationInput()),
    });
    assert.equal(anonymous.status, 401);

    const customer = await register(baseUrl, "customer@example.test");
    const customerReviewerLogin = await fetch(
      `${baseUrl}/api/auth/reviewer-login`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "customer@example.test",
          password: "correct horse battery staple",
        }),
      },
    );
    assert.equal(customerReviewerLogin.status, 403);
    assert.equal(customerReviewerLogin.headers.get("set-cookie"), null);
    assert.equal(
      (await customerReviewerLogin.json()).error,
      "Reviewer access required.",
    );
    const invalidReviewerLogin = await fetch(
      `${baseUrl}/api/auth/reviewer-login`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "reviewer@example.test",
          password: "incorrect password",
        }),
      },
    );
    assert.equal(invalidReviewerLogin.status, 401);
    const missingConsent = await fetch(`${baseUrl}/api/box-office/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify(applicationInput({ acknowledgements: [] })),
    });
    assert.equal(missingConsent.status, 422);

    const duplicateReferences = applicationInput({
      revenueStreams: [
        ...applicationInput().revenueStreams,
        { ...applicationInput().revenueStreams[0], category: "ott_streaming" },
      ],
    });
    const invalidRevenue = await fetch(`${baseUrl}/api/box-office/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify(duplicateReferences),
    });
    assert.equal(invalidRevenue.status, 422);
    assert.ok((await invalidRevenue.json()).validationErrors.some((message) => message.includes("references must be unique")));

    const submission = applicationInput();
    const createResponse = await fetch(`${baseUrl}/api/box-office/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify(submission),
    });
    const { application } = await createResponse.json();
    assert.equal(createResponse.status, 201);
    assert.match(application.id, /^BO-\d{4}-[A-F0-9]+$/);
    assert.equal(application.status, "submitted");
    assert.equal(application.premiumEstimate, undefined);
    assert.equal(application.verifiedEligibleRevenueRupees, null);
    assert.equal(application.revenueStreams[0].acceptanceStatus, "pending_human_review");
    assert.equal(application.revenueStreams[0].verificationStatus, "not_verified");
    assert.equal(application.revenueStreams[0].reviewerAcceptedNetRevenueRupees, null);
    assert.equal(application.film.directorName, "Example Director");
    assert.deepEqual(application.film.producerNames, ["Example Producer"]);
    assert.deepEqual(application.film.castNames, ["Example Actor"]);
    assert.equal(application.consent.acknowledgements.length, config.applicationAcknowledgements.length);
    assert.ok(application.consent.acknowledgements.every(({ acceptedAt }) => acceptedAt === application.consent.acceptedAt));
    assert.equal(application.documents.find(({ id }) => id === "theatrical_distribution").status, "submitted");
    assert.equal(application.documents.find(({ id }) => id === "final_budget").status, "not_submitted");
    assert.equal(application.payment.status, "not_configured");
    assert.equal(application.policy, null);
    const customerDashboardResponse = await fetch(`${baseUrl}/api/customer/dashboard`, {
      headers: { Cookie: customer.cookie },
    });
    const customerDashboard = await customerDashboardResponse.json();
    assert.equal(customerDashboardResponse.status, 200);
    assert.equal(customerDashboard.user.email, "customer@example.test");
    assert.equal("passwordSalt" in customerDashboard.user, false);
    assert.deepEqual(customerDashboard.summary, {
      activePolicies: 0,
      issuedPolicies: 0,
      applicationsInProgress: 1,
      openClaims: 0,
      pendingPayments: 0,
    });
    assert.deepEqual(customerDashboard.applications.map(({ id }) => id), [application.id]);
    assert.equal(customerDashboard.quotes.length, 0);
    assert.equal(customerDashboard.activity[0].description, "Box Office application submitted");
    assert.equal(customerDashboard.documents.length, 1);
    assert.equal(customerDashboard.documents[0].kind, "reference_only");

    const documentReference = await fetch(
      `${baseUrl}/api/box-office/applications/${application.id}/documents`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: customer.cookie },
        body: JSON.stringify({
          documentId: "final_budget",
          evidenceReference: "secured-index-budget-001",
        }),
      },
    );
    const referencedDocument = await documentReference.json();
    assert.equal(documentReference.status, 201);
    assert.equal(referencedDocument.application.documents.find(({ id }) => id === "final_budget").status, "submitted");

    const duplicate = await fetch(`${baseUrl}/api/box-office/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify(submission),
    });
    assert.equal(duplicate.status, 409);

    const changeResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${encodeURIComponent(application.id)}/release-date-changes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: customer.cookie },
        body: JSON.stringify({ proposedDate: "2099-07-01", reason: "Distributor requested a later release date." }),
      },
    );
    const changeResult = await changeResponse.json();
    assert.equal(changeResponse.status, 201);
    assert.equal(changeResult.change.status, "pending_human_review");
    assert.equal(changeResult.application.release.theatricalDate, "2099-06-15");
    assert.ok(changeResult.application.auditEvents.at(-1).hash);

    const claimResponse = await fetch(`${baseUrl}/api/box-office/applications/${application.id}/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify({}),
    });
    assert.equal(claimResponse.status, 409);

    const reviewerLogin = await fetch(`${baseUrl}/api/auth/reviewer-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "reviewer@example.test", password: reviewerPassword }),
    });
    assert.equal(reviewerLogin.status, 200);
    const reviewerLoginBody = await reviewerLogin.json();
    assert.equal(reviewerLoginBody.user.role, "reviewer");
    const reviewerCookie = reviewerLogin.headers.get("set-cookie").split(";")[0];
    const premiumApplicationId = "BO-2026-PREMIUM-TEST";
    const riskPremiumUrl =
      `${baseUrl}/api/underwriting/box-office/applications/${premiumApplicationId}/risk-premium`;
    const draftWithoutRiskAssessment = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}/calculation-drafts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          configurationVersion: boxOfficeConfig.calculation.version,
          currency: "INR",
          reviewerNote: "Draft must require saved risk-based premium.",
        }),
      },
    );
    assert.equal(draftWithoutRiskAssessment.status, 409);

    const riskPremiumRequest = (payload, applicationId = premiumApplicationId) => fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${applicationId}/risk-premium`,
      {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
      body: JSON.stringify(payload),
      },
    );
    const customerPremiumAttempt = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${premiumApplicationId}/risk-premium`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: customer.cookie },
        body: JSON.stringify({}),
      },
    );
    assert.equal(customerPremiumAttempt.status, 403);
    const missingAssessment = await riskPremiumRequest({}, application.id);
    assert.equal(missingAssessment.status, 409);
    assert.match((await missingAssessment.json()).error, /risk assessment/i);

    const insufficientPremium = await riskPremiumRequest({}, "BO-2026-LEGACY");
    assert.equal(insufficientPremium.status, 409);
    assert.match((await insufficientPremium.json()).error, /usable risk evidence is required/i);

    const applicationAfterInsufficientPremium = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/BO-2026-LEGACY`,
      { headers: { Cookie: reviewerCookie } },
    );
    assert.equal(
      (await applicationAfterInsufficientPremium.json()).application.riskBasedPremiumCalculations,
      undefined,
    );

    const clientAssessmentOverride = await riskPremiumRequest({
      insuredLimitRupees: 100000000,
      riskAssessment: {
        assessmentStatus: "ASSESSED",
        riskScore: 1,
        riskCategory: "low",
      },
    });
    assert.equal(clientAssessmentOverride.status, 422);

    for (const clientFinancialValue of [
      { insuredLimitRupees: 300000000 },
      { approvedProductionBudgetRupees: 1000000000 },
      { baseRate: 0.01 },
      { riskLoadingRate: 0.9 },
    ]) {
      const invalidPremium = await riskPremiumRequest(clientFinancialValue);
      assert.equal(invalidPremium.status, 422);
    }

    const savedPremiumResponse = await riskPremiumRequest({});
    const { premiumCalculation } = await savedPremiumResponse.json();
    assert.equal(savedPremiumResponse.status, 201);
    assert.equal(premiumCalculation.approvedProductionBudgetRupees, 1000000000);
    assert.equal(premiumCalculation.revenueThresholdRupees, 490000000);
    assert.equal(premiumCalculation.insuredLimitRupees, 200000000);
    assert.equal(premiumCalculation.basePremiumRupees, 50000000);
    assert.equal(premiumCalculation.riskLoadingRate, 0.02);
    assert.equal(premiumCalculation.riskLoadingPremiumRupees, 20000000);
    assert.equal(premiumCalculation.totalPremiumRupees, 70000000);
    assert.equal(premiumCalculation.currency, "INR");
    assert.equal(premiumCalculation.applicationId, premiumApplicationId);
    assert.equal(premiumCalculation.riskAssessment.assessmentTimestamp, "2026-11-03T12:00:00.000Z");
    assert.equal(premiumCalculation.riskAssessment.id, "RISK-ASSESSED-TEST");
    assert.equal(premiumCalculation.riskAssessment.reviewerId, "reviewer-account");
    assert.equal(premiumCalculation.reviewerId, reviewerLoginBody.user.id);
    assert.ok(premiumCalculation.configurationSnapshot);
    assert.match(premiumCalculation.calculatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(premiumCalculation.calculationBreakdown.result, 70000000);

    const repeatPremiumResponse = await riskPremiumRequest({});
    const repeatPremiumResult = await repeatPremiumResponse.json();
    assert.equal(repeatPremiumResponse.status, 200);
    assert.equal(repeatPremiumResult.reused, true);
    assert.equal(repeatPremiumResult.premiumCalculation.id, premiumCalculation.id);

    const secondCalculation = await riskPremiumRequest({});
    assert.equal(secondCalculation.status, 200);
    const savedReviewerApplication = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${premiumApplicationId}`,
      { headers: { Cookie: reviewerCookie } },
    );
    const persistedPremiumApplication = (await savedReviewerApplication.json()).application;
    assert.equal(persistedPremiumApplication.riskBasedPremiumCalculations.length, 1);
    assert.equal(persistedPremiumApplication.film.title, "Premium Test Film");
    assert.equal(persistedPremiumApplication.payment.status, "not_configured");
    assert.equal(persistedPremiumApplication.policy, null);
    assert.ok(
      persistedPremiumApplication.riskBasedPremiumCalculations.every(
        ({ applicationId, reviewerId, riskAssessment }) =>
          applicationId === premiumApplicationId &&
          reviewerId === reviewerLoginBody.user.id &&
          riskAssessment.id === "RISK-ASSESSED-TEST",
      ),
    );
    assert.ok(
      persistedPremiumApplication.auditEvents.some(
        ({ type }) => type === "risk_based_illustrative_premium_calculated",
      ),
    );
    const acceptedPremiumRevenue = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${premiumApplicationId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          revenueEntryId: persistedPremiumApplication.revenueStreams[0].id,
          decision: "accepted",
          acceptedNetRevenueRupees: persistedPremiumApplication.revenueStreams[0].declaredNetProducerRevenue,
          reviewerNote: "Premium test revenue agreement reviewed and accepted.",
        }),
      },
    );
    assert.equal(acceptedPremiumRevenue.status, 200);

    const clientPremiumApproval = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${premiumApplicationId}/decision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          decision: "approved",
          reason: "Test that client financial overrides are rejected.",
          totalPremiumRupees: 1,
        }),
      },
    );
    assert.equal(clientPremiumApproval.status, 422);

    const policyApprovalResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${premiumApplicationId}/decision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          decision: "approved",
          reason: "Risk assessment and financial breakdown reviewed.",
        }),
      },
    );
    const policyApproval = await policyApprovalResponse.json();
    assert.equal(policyApprovalResponse.status, 200);
    assert.equal(policyApproval.policyIssued, true);
    assert.equal(policyApproval.paymentProcessed, false);
    assert.equal(policyApproval.application.status, "active");
    assert.equal(policyApproval.application.approvedProductionBudgetRupees, 1000000000);
    assert.equal(policyApproval.application.policy.status, "active");
    assert.equal(policyApproval.application.policy.activeAt, policyApproval.application.policy.issuedAt);
    assert.equal(
      policyApproval.application.policy.financialSnapshot.totalPremiumRupees,
      70000000,
    );
    assert.equal(
      policyApproval.application.policy.financialSnapshot.configurationVersion,
      premiumCalculation.configurationVersion,
    );
    assert.equal(
      policyApproval.application.policy.snapshot.financial.basePremiumRupees,
      50000000,
    );
    assert.equal(
      policyApproval.application.policy.movieReleaseDate,
      "2099-12-01",
    );
    assert.ok(Array.isArray(policyApproval.application.policy.policyTerms.terms));
    assert.ok(Array.isArray(policyApproval.application.policy.policyTerms.exclusions));
    assert.equal(policyApproval.application.policy.document.version, "policy-document-v1");
    assert.match(
      policyApproval.application.policy.document.documentReference,
      /^policy:CS-BO-/,
    );
    assert.equal(
      policyApproval.application.policy.billingRules.installments,
      "customer_selectable",
    );
    assert.equal(policyApproval.application.policy.billing.status, "unpaid");
    assert.equal(policyApproval.application.policy.billing.dueDate, null);
    assert.ok(
      policyApproval.application.auditEvents.some(
        ({ type }) => type === "policy_issued",
      ),
    );
    assert.equal(
      policyApproval.application.reviewOutcome.reviewerId,
      reviewerLoginBody.user.id,
    );
    const duplicatePolicyApprovalResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${premiumApplicationId}/decision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          decision: "approved",
          reason: "Confirm the existing active prototype policy.",
        }),
      },
    );
    const duplicatePolicyApproval = await duplicatePolicyApprovalResponse.json();
    assert.equal(duplicatePolicyApprovalResponse.status, 200);
    assert.equal(duplicatePolicyApproval.alreadyIssued, true);
    assert.equal(
      duplicatePolicyApproval.application.policy.policyNumber,
      policyApproval.application.policy.policyNumber,
    );

    const reviewerSession = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: reviewerCookie },
    });
    assert.equal((await reviewerSession.json()).user.role, "reviewer");
    const reviewerRiskAnalysis = await fetch(`${baseUrl}/api/risk-analysis`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reviewerCookie,
      },
      body: JSON.stringify({
        productionBudget: 5000000,
        budgetCurrency: "INR",
        eligibleRevenue: 5000000,
        revenueCurrency: "INR",
        revenueVerificationStatus: "verified",
        revenueSource: "reviewer-verified test evidence",
      }),
    });
    const reviewerRiskAnalysisBody = await reviewerRiskAnalysis.json();
    assert.equal(reviewerRiskAnalysis.status, 200);
    assert.equal(reviewerRiskAnalysisBody.status, "analyzed");
    assert.equal(reviewerRiskAnalysisBody.metrics.revenueToBudgetRatio.value, 1);
    const reviewerCommercialRisk = await fetch(`${baseUrl}/api/risk-analysis`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reviewerCookie,
      },
      body: JSON.stringify({
        commercialRisk: {
          applicationId: "BO-2026-NOT-FOUND",
          people: [],
          comparableMovieIds: [],
        },
      }),
    });
    assert.equal(reviewerCommercialRisk.status, 404);
    assert.equal(
      (await reviewerCommercialRisk.json()).error,
      "Box Office application not found.",
    );

    const policyholderLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "policyholder@example.test",
        password: "policyholder test password",
      }),
    });
    assert.equal(policyholderLogin.status, 200);
    const policyholderCookie = policyholderLogin.headers.get("set-cookie").split(";")[0];
    const policyPdf = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/policy/pdf`,
      { headers: { Cookie: policyholderCookie } },
    );
    const policyPdfBytes = Buffer.from(await policyPdf.arrayBuffer());
    assert.equal(policyPdf.status, 200);
    assert.equal(policyPdf.headers.get("content-type"), "application/pdf");
    assert.match(
      policyPdf.headers.get("content-disposition"),
      new RegExp(policyApproval.application.policy.policyNumber),
    );
    assert.equal(policyPdfBytes.subarray(0, 5).toString(), "%PDF-");
    const repeatPolicyPdf = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/policy/pdf`,
      { headers: { Cookie: policyholderCookie } },
    );
    assert.equal(repeatPolicyPdf.status, 200);
    const unauthorizedPolicyPdf = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/policy/pdf`,
      { headers: { Cookie: customer.cookie } },
    );
    assert.equal(unauthorizedPolicyPdf.status, 404);
    const reviewerPolicyPdf = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/policy/pdf`,
      { headers: { Cookie: reviewerCookie } },
    );
    assert.equal(reviewerPolicyPdf.status, 200);
    const billingPlanResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/plan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: policyholderCookie,
        },
        body: JSON.stringify({ plan: "installments", installmentCount: 2 }),
      },
    );
    assert.equal(billingPlanResponse.status, 200);
    const billingPlan = await billingPlanResponse.json();
    assert.equal(billingPlan.billing.dueDate, "2099-12-15");
    assert.deepEqual(
      billingPlan.billing.installments.map(({ amountRupees }) => amountRupees),
      [35000000, 35000000],
    );
    for (const [amountRupees, paymentReference] of [
      [0, "TEST-BILLING-ZERO"],
      [-1, "TEST-BILLING-NEGATIVE"],
      [70000001, "TEST-BILLING-OVER"],
    ]) {
      const invalidPayment = await fetch(
        `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/payments`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: policyholderCookie,
          },
          body: JSON.stringify({ amountRupees, paymentReference }),
        },
      );
      assert.equal(invalidPayment.status, 422);
    }
    const firstPayment = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/payments`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: policyholderCookie,
        },
        body: JSON.stringify({
          amountRupees: 35000000,
          paymentReference: "TEST-BILLING-001",
        }),
      },
    );
    assert.equal(firstPayment.status, 201);
    const firstPaymentBody = await firstPayment.json();
    assert.equal(firstPaymentBody.billing.status, "partially_paid");
    assert.equal(firstPaymentBody.billing.remainingBalanceRupees, 35000000);
    assert.match(firstPaymentBody.invoice.invoiceNumber, /^CS-INV-\d{4}-\d{4}$/);
    assert.equal(firstPaymentBody.invoice.amountRupees, 35000000);
    assert.equal(firstPaymentBody.invoice.paidBeforePaymentRupees, 0);
    assert.equal(firstPaymentBody.invoice.remainingBalanceRupees, 35000000);
    assert.equal(firstPaymentBody.billing.invoices.length, 1);
    const existingInvoiceRepair = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/invoices/${encodeURIComponent("TEST-BILLING-001")}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: policyholderCookie,
        },
        body: JSON.stringify({ paymentReference: "TEST-BILLING-001" }),
      },
    );
    const existingInvoiceRepairBody = await existingInvoiceRepair.json();
    assert.equal(existingInvoiceRepair.status, 200);
    assert.equal(existingInvoiceRepairBody.alreadyExists, true);
    assert.equal(existingInvoiceRepairBody.invoice.id, firstPaymentBody.invoice.id);
    const firstInvoicePdf = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/invoices/${firstPaymentBody.invoice.id}/pdf`,
      { headers: { Cookie: policyholderCookie } },
    );
    const firstInvoicePdfBytes = Buffer.from(await firstInvoicePdf.arrayBuffer());
    assert.equal(firstInvoicePdf.status, 200);
    assert.equal(firstInvoicePdf.headers.get("content-type"), "application/pdf");
    assert.equal(firstInvoicePdfBytes.subarray(0, 5).toString(), "%PDF-");
    const duplicatePayment = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/payments`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: policyholderCookie,
        },
        body: JSON.stringify({
          amountRupees: 35000000,
          paymentReference: "TEST-BILLING-001",
        }),
      },
    );
    assert.equal(duplicatePayment.status, 409);
    const secondPayment = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/payments`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: policyholderCookie,
        },
        body: JSON.stringify({
          amountRupees: 35000000,
          paymentReference: "TEST-BILLING-002",
        }),
      },
    );
    assert.equal(secondPayment.status, 201);
    const secondPaymentBody = await secondPayment.json();
    assert.equal(secondPaymentBody.billing.status, "paid");
    assert.equal(secondPaymentBody.invoice.amountRupees, 35000000);
    assert.equal(secondPaymentBody.invoice.paidBeforePaymentRupees, 35000000);
    assert.equal(secondPaymentBody.billing.invoices.length, 2);
    assert.equal(secondPaymentBody.billing.paidAmountRupees, 70000000);
    assert.equal(secondPaymentBody.billing.remainingBalanceRupees, 0);
    const overpayment = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing/payments`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: policyholderCookie,
        },
        body: JSON.stringify({
          amountRupees: 1,
          paymentReference: "TEST-BILLING-003",
        }),
      },
    );
    assert.equal(overpayment.status, 422);
    assert.match((await overpayment.json()).error, /already fully paid/i);
    const invalidPolicyBilling = await fetch(
      `${baseUrl}/api/box-office/applications/BO-NOT-A-POLICY/billing`,
      { headers: { Cookie: policyholderCookie } },
    );
    assert.equal(invalidPolicyBilling.status, 404);
    const policyholderDashboardResponse = await fetch(`${baseUrl}/api/customer/dashboard`, {
      headers: { Cookie: policyholderCookie },
    });
    const policyholderDashboard = await policyholderDashboardResponse.json();
    assert.equal(policyholderDashboard.summary.activePolicies, 1);
    assert.equal(policyholderDashboard.summary.issuedPolicies, 1);
    assert.deepEqual(
      policyholderDashboard.policies.map(({ policyNumber }) => policyNumber).sort(),
      ["POL-TEST-001", policyApproval.application.policy.policyNumber].sort(),
    );
    assert.equal(policyholderDashboard.applications.some(({ id }) => id === application.id), false);

    const crossOwnerClaim = await fetch(
      `${baseUrl}/api/box-office/applications/${application.id}/claims`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: policyholderCookie },
        body: JSON.stringify({
          incidentDate: "2026-10-30",
          description: "Customer must not access another owner's application.",
        }),
      },
    );
    assert.equal(crossOwnerClaim.status, 404);
    const claimSubmission = await fetch(
      `${baseUrl}/api/box-office/applications/BO-2026-ISSUED-TEST/claims`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: policyholderCookie },
        body: JSON.stringify({
          incidentDate: "2026-10-30",
          description: "A loss was discovered after the scheduled production day.",
          claimedAmountRupees: 125000,
          evidenceReferences: ["claim-evidence-reference-1"],
        }),
      },
    );
    const submittedClaim = await claimSubmission.json();
    assert.equal(claimSubmission.status, 201);
    assert.equal(submittedClaim.claim.status, "pending_review");
    assert.equal(submittedClaim.claim.decision, null);
    assert.equal(submittedClaim.claim.claimedAmountRupees, 125000);
    assert.match(submittedClaim.claim.id, /^CL-\d{4}-[A-F0-9]+$/);
    const claimDashboardResponse = await fetch(`${baseUrl}/api/customer/dashboard`, {
      headers: { Cookie: policyholderCookie },
    });
    const claimDashboard = await claimDashboardResponse.json();
    assert.equal(claimDashboard.summary.openClaims, 1);
    assert.equal(claimDashboard.claims[0].id, submittedClaim.claim.id);
    assert.equal(claimDashboard.claims[0].status, "pending_review");
    const reviewerClaimsResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/claims`,
      { headers: { Cookie: reviewerCookie } },
    );
    const reviewerClaims = await reviewerClaimsResponse.json();
    assert.equal(reviewerClaimsResponse.status, 200);
    assert.equal(
      reviewerClaims.claims.some(({ id }) => id === submittedClaim.claim.id),
      true,
    );
    const reviewerClaim = reviewerClaims.claims.find(
      ({ id }) => id === submittedClaim.claim.id,
    );
    assert.equal(reviewerClaim.applicationId, "BO-2026-ISSUED-TEST");
    assert.equal(reviewerClaim.policyNumber, "POL-TEST-001");
    assert.equal(reviewerClaim.claimant, "Customer not provided");
    assert.deepEqual(reviewerClaim.evidenceReferences, ["claim-evidence-reference-1"]);
    const customerReviewerClaimsResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/claims`,
      { headers: { Cookie: customer.cookie } },
    );
    assert.equal(customerReviewerClaimsResponse.status, 403);
    const deniedConfigurationList = await fetch(
      `${baseUrl}/api/underwriting/box-office/calculation-configurations`,
      { headers: { Cookie: customer.cookie } },
    );
    assert.equal(deniedConfigurationList.status, 403);
    const reviewerList = await fetch(`${baseUrl}/api/underwriting/box-office/applications`, {
      headers: { Cookie: reviewerCookie },
    });
    assert.equal(reviewerList.status, 200);
    const configurationListResponse = await fetch(
      `${baseUrl}/api/underwriting/box-office/calculation-configurations`,
      { headers: { Cookie: reviewerCookie } },
    );
    const calculationConfigurations = await configurationListResponse.json();
    assert.equal(configurationListResponse.status, 200);
    assert.deepEqual(
      calculationConfigurations.configurations.map(({ version }) => version),
      [archivedCalculation.version, boxOfficeConfig.calculation.version],
    );
    const legacyDetailResponse = await fetch(
      `${baseUrl}/api/box-office/applications/BO-2026-LEGACY`,
      { headers: { Cookie: reviewerCookie } },
    );
    const legacyDetail = (await legacyDetailResponse.json()).application;
    assert.equal(legacyDetailResponse.status, 200);
    assert.equal(legacyDetail.revenueStreams[0].reviewerAcceptedNetRevenueRupees, null);
    assert.equal(legacyDetail.revenueStreams[0].verifiedNetProducerRevenueRupees, null);

    const customerRevenueDecision = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: customer.cookie },
        body: JSON.stringify({
          revenueEntryId: application.revenueStreams[0].id,
          decision: "accepted",
          reviewerNote: "Customer cannot make this reviewer decision.",
        }),
      },
    );
    assert.equal(customerRevenueDecision.status, 403);

    const revenueEntryId = application.revenueStreams[0].id;
    const unacceptedVerification = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          revenueEntryId,
          decision: "verified",
          reviewerNote: "Evidence checked before acceptance.",
        }),
      },
    );
    const unacceptedVerificationBody = await unacceptedVerification.json();
    assert.equal(unacceptedVerification.status, 200);
    assert.equal(
      unacceptedVerificationBody.application.revenueStreams.find(({ id }) => id === revenueEntryId).verificationStatus,
      "verified",
    );

    const rejectedRevenue = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          revenueEntryId,
          decision: "rejected",
          reviewerNote: "The agreement reference does not support this declaration.",
        }),
      },
    );
    assert.equal(rejectedRevenue.status, 200);
    assert.equal((await rejectedRevenue.json()).application.revenueStreams[0].acceptanceStatus, "rejected");

    const invalidAcceptedRevenue = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          revenueEntryId,
          decision: "accepted",
          acceptedNetRevenueRupees: 6000000,
          reviewerNote: "Amount is greater than the applicant declaration.",
        }),
      },
    );
    assert.equal(invalidAcceptedRevenue.status, 422);

    const acceptedRevenue = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          revenueEntryId,
          decision: "accepted",
          acceptedNetRevenueRupees: 5000000,
          reviewerNote: "Agreement supports a lower accepted net revenue amount.",
        }),
      },
    );
    const acceptedApplication = (await acceptedRevenue.json()).application;
    assert.equal(acceptedRevenue.status, 200);
    assert.equal(acceptedApplication.revenueStreams[0].acceptanceStatus, "accepted");
    assert.equal(acceptedApplication.revenueStreams[0].reviewerAcceptedNetRevenueRupees, 5000000);
    assert.equal(acceptedApplication.revenueStreams[0].verificationStatus, "not_verified");
    assert.equal(acceptedApplication.verifiedEligibleRevenueRupees, null);

    const verifiedRevenue = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          revenueEntryId,
          decision: "verified",
          reviewerNote: "The referenced agreement was reviewed separately.",
        }),
      },
    );
    const verifiedApplication = (await verifiedRevenue.json()).application;
    assert.equal(verifiedRevenue.status, 200);
    assert.equal(verifiedApplication.revenueStreams[0].verificationStatus, "verified");
    assert.equal(verifiedApplication.revenueStreams[0].verifiedNetProducerRevenueRupees, 5000000);
    assert.equal(verifiedApplication.verifiedEligibleRevenueRupees, 5000000);
    assert.equal(verifiedApplication.revenueStreams[0].reviewHistory.length, 4);

    const draftInputs = {
      configurationVersion: archivedCalculation.version,
      currency: "INR",
      benchmarkRupees: 9000000,
      eligibleLossRupees: 250000,
      reviewerNote: "Save a versioned academic calculation for discussion.",
    };
    const invalidCurrencyDraft = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${premiumApplicationId}/calculation-drafts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({ ...draftInputs, currency: "USD" }),
      },
    );
    assert.equal(invalidCurrencyDraft.status, 422);
    const invalidRateDraft = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${premiumApplicationId}/calculation-drafts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({ ...draftInputs, baseRate: 1.1 }),
      },
    );
    assert.equal(invalidRateDraft.status, 422);
    const invalidVersionDraft = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${premiumApplicationId}/calculation-drafts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({ ...draftInputs, configurationVersion: "unknown-version" }),
      },
    );
    assert.equal(invalidVersionDraft.status, 422);
    const draftResponse = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${premiumApplicationId}/calculation-drafts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify(draftInputs),
      },
    );
    const { calculationDraft } = await draftResponse.json();
    assert.equal(draftResponse.status, 201);
    assert.equal(calculationDraft.configurationVersion, archivedCalculation.version);
    assert.equal(calculationDraft.premiumEstimate.estimatedPremiumRupees, 70000000);
    assert.equal(calculationDraft.premiumEstimate.riskAssessment.riskCategory, "moderate");
    assert.equal(calculationDraft.premiumEstimate.ratingInputs.riskLoadingRate, 0.02);
    assert.ok(calculationDraft.riskPremiumConfigurationSnapshot);
    assert.equal(calculationDraft.premiumEstimate.ratingInputs.currency, "INR");
    assert.equal(calculationDraft.revenueCalculation.verifiedEligibleRevenueRupees, 0);
    assert.equal(calculationDraft.shortfallCalculation.status, "not_configured");
    assert.equal(calculationDraft.lossCalculation.candidateEligibleLossRupees, 250000);
    assert.equal(calculationDraft.lossCalculation.approvedPayoutRupees, null);
    assert.equal(calculationDraft.decision.status, "illustrative_draft");
    const reviewerPremiumApplicationDetail = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${premiumApplicationId}`,
      { headers: { Cookie: reviewerCookie } },
    );
    const reviewedApplication = (await reviewerPremiumApplicationDetail.json()).application;
    assert.equal(reviewerPremiumApplicationDetail.status, 200);
    assert.equal(reviewedApplication.calculationDrafts.length, 1);
    assert.equal(reviewedApplication.calculationDrafts[0].id, calculationDraft.id);
    assert.equal(reviewedApplication.reviewDecisions.at(-1).decision, "illustrative_calculation_draft_created");

    const requestMoreInformation = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          status: "additional_information_required",
          reviewerNote: "Please clarify the release confirmation evidence.",
        }),
      },
    );
    assert.equal(requestMoreInformation.status, 200);
    const customerResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${application.id}/responses`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: customer.cookie },
        body: JSON.stringify({ message: "The distributor confirmed the release date in the referenced agreement." }),
      },
    );
    const customerResponseResult = await customerResponse.json();
    assert.equal(customerResponse.status, 201);
    assert.equal(customerResponseResult.application.status, "customer_response_received");
    assert.equal(customerResponseResult.application.customerResponses.length, 1);
    const continueReview = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          status: "underwriting_review",
          reviewerNote: "Customer information received; continue review.",
        }),
      },
    );
    assert.equal(continueReview.status, 200);

    const illustrativeEstimate = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}/indicative-premium`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          draftPayoutLimitRupees: 1000000,
          draftBaseRate: 0.02,
          draftRiskMultiplier: 1.5,
        }),
      },
    );
    const estimateResult = await illustrativeEstimate.json();
    assert.equal(illustrativeEstimate.status, 410);
    assert.match(estimateResult.error, /risk-based premium calculation/i);

    const invalidEstimate = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${application.id}/indicative-premium`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          draftPayoutLimitRupees: Number.MAX_SAFE_INTEGER,
          draftBaseRate: 1,
          draftRiskMultiplier: 10,
        }),
      },
    );
    assert.equal(invalidEstimate.status, 410);

    const documentDecision = await fetch(`${baseUrl}/api/underwriting/box-office/applications/${application.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
      body: JSON.stringify({
        documentId: "theatrical_distribution",
        documentStatus: "verified",
        reviewerNote: "Reviewed the referenced agreement record.",
      }),
    });
    const reviewedDocument = await documentDecision.json();
    assert.equal(documentDecision.status, 200);
    assert.equal(reviewedDocument.application.documents.find(({ id }) => id === "theatrical_distribution").status, "verified");

    const changeDecision = await fetch(`${baseUrl}/api/underwriting/box-office/applications/${application.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
      body: JSON.stringify({
        releaseChangeRequestId: changeResult.change.requestedAt,
        decision: "accepted",
        reviewerNote: "Distributor evidence reviewed; date update recorded.",
      }),
    });
    const reviewedChange = await changeDecision.json();
    assert.equal(changeDecision.status, 200);
    assert.equal(reviewedChange.application.release.theatricalDate, "2099-07-01");
    assert.equal(reviewedChange.application.releaseDateChangeRequests[0].status, "accepted");

    const issueAttempt = await fetch(`${baseUrl}/api/underwriting/box-office/applications/${application.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
      body: JSON.stringify({ status: "approved_for_issuance" }),
    });
    assert.equal(issueAttempt.status, 409);

    const withdrawal = await fetch(`${baseUrl}/api/box-office/applications/${application.id}/withdraw`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify({ reason: "Applicant no longer wishes to continue." }),
    });
    const withdrawn = await withdrawal.json();
    assert.equal(withdrawal.status, 200);
    assert.equal(withdrawn.application.status, "withdrawn");
    assert.equal(withdrawn.application.auditEvents.at(-1).type, "application_withdrawn");

    const secondCustomer = await register(
      baseUrl,
      "other-customer@example.test",
      { role: "reviewer" },
    );
    assert.equal(secondCustomer.user.role, "customer");
    const privateRecord = await fetch(`${baseUrl}/api/box-office/applications/${application.id}`, {
      headers: { Cookie: secondCustomer.cookie },
    });
    assert.equal(privateRecord.status, 404);
    const secondCustomerDashboard = await fetch(`${baseUrl}/api/customer/dashboard`, {
      headers: { Cookie: secondCustomer.cookie },
    });
    const secondDashboard = await secondCustomerDashboard.json();
    assert.equal(secondCustomerDashboard.status, 200);
    assert.equal(secondDashboard.applications.length, 0);
    assert.equal(secondDashboard.quotes.length, 0);
    assert.equal(secondDashboard.policies.length, 0);
    assert.equal(secondDashboard.claims.length, 0);
    const secondCustomerApplicationResponse = await fetch(
      `${baseUrl}/api/box-office/applications`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify(applicationInput()),
      },
    );
    const secondCustomerApplication = (
      await secondCustomerApplicationResponse.json()
    ).application;
    assert.equal(secondCustomerApplicationResponse.status, 201);
    const ownerSecondApplicationDetail = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: secondCustomer.cookie } },
    );
    assert.equal(ownerSecondApplicationDetail.status, 200);
    const nonOwnerApplicationDetail = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: customer.cookie } },
    );
    assert.equal(nonOwnerApplicationDetail.status, 404);
    const customerReviewerDetail = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: secondCustomer.cookie } },
    );
    assert.equal(customerReviewerDetail.status, 403);
    const customerReviewerDecision = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${secondCustomerApplication.id}/decision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify({
          decision: "approved",
          reason: "Customer cannot approve their own application.",
        }),
      },
    );
    assert.equal(customerReviewerDecision.status, 403);
    const reviewerQueueResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications`,
      { headers: { Cookie: reviewerCookie } },
    );
    const reviewerQueue = await reviewerQueueResponse.json();
    assert.equal(reviewerQueueResponse.status, 200);
    assert.equal(
      reviewerQueue.applications.some(
        ({ id }) => id === secondCustomerApplication.id,
      ),
      true,
    );
    const reviewerApplicationDetail = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: reviewerCookie } },
    );
    const reviewerDetails = await reviewerApplicationDetail.json();
    assert.equal(reviewerApplicationDetail.status, 200);
    assert.equal(
      reviewerDetails.application.revenueStreams[0].evidenceReference,
      "agreement-index-1",
    );
    const clarificationDecisionResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${secondCustomerApplication.id}/decision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          decision: "needs_clarification",
          reason: "Please provide a clearer distributor settlement statement.",
        }),
      },
    );
    const clarificationDecision = await clarificationDecisionResponse.json();
    assert.equal(clarificationDecisionResponse.status, 200);
    assert.equal(clarificationDecision.policyIssued, false);
    assert.equal(clarificationDecision.paymentProcessed, false);
    assert.equal(
      clarificationDecision.application.status,
      "additional_information_required",
    );
    const clarificationRevenue = await fetch(
      `${baseUrl}/api/underwriting/box-office/applications/${secondCustomerApplication.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          revenueEntryId: secondCustomerApplication.revenueStreams[0].id,
          decision: "needs_clarification",
          reviewerNote: "Please clarify the supporting revenue schedule.",
        }),
      },
    );
    const clarifiedRevenue = await clarificationRevenue.json();
    assert.equal(clarificationRevenue.status, 200);
    assert.equal(
      clarifiedRevenue.application.revenueStreams[0].acceptanceStatus,
      "needs_clarification",
    );
    const clarificationDashboardResponse = await fetch(
      `${baseUrl}/api/customer/dashboard`,
      { headers: { Cookie: secondCustomer.cookie } },
    );
    const clarificationDashboard = await clarificationDashboardResponse.json();
    const dashboardApplication = clarificationDashboard.applications.find(
      ({ id }) => id === secondCustomerApplication.id,
    );
    assert.equal(clarificationDashboardResponse.status, 200);
    assert.equal(dashboardApplication.reviewOutcome.decision, "needs_clarification");
    assert.equal(
      dashboardApplication.reviewOutcome.reason,
      "Please provide a clearer distributor settlement statement.",
    );
    assert.equal(
      dashboardApplication.revenueStreams[0].acceptanceStatus,
      "needs_clarification",
    );
    const emptyClarificationResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}/responses`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify({ message: "   " }),
      },
    );
    assert.equal(emptyClarificationResponse.status, 422);
    const invalidClarificationEvidence = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}/responses`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify({
          message: "We are responding to the clarification request.",
          evidenceReferences: ["same-reference", " SAME-REFERENCE "],
        }),
      },
    );
    assert.equal(invalidClarificationEvidence.status, 422);
    const crossCustomerResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}/responses`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: customer.cookie },
        body: JSON.stringify({
          message: "This application belongs to another customer.",
        }),
      },
    );
    assert.equal(crossCustomerResponse.status, 404);
    const reviewerCannotSubmitCustomerResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}/responses`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reviewerCookie },
        body: JSON.stringify({
          message: "Reviewer accounts cannot submit customer responses.",
        }),
      },
    );
    assert.equal(reviewerCannotSubmitCustomerResponse.status, 403);
    const clarificationResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}/responses`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify({
          message: "We have provided the requested distributor settlement details.",
          evidenceReferences: ["settlement-file-reference-2026"],
        }),
      },
    );
    const clarificationResult = await clarificationResponse.json();
    assert.equal(clarificationResponse.status, 201);
    assert.equal(clarificationResult.application.status, "customer_response_received");
    assert.deepEqual(
      clarificationResult.application.customerResponses[0].evidenceReferences,
      ["settlement-file-reference-2026"],
    );
    assert.equal(
      clarificationResult.application.reviewOutcome.decision,
      "needs_clarification",
    );
    const duplicateClarificationResponse = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}/responses`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify({
          message: "A duplicate response should not be accepted.",
        }),
      },
    );
    assert.equal(duplicateClarificationResponse.status, 409);
    const reviewerViewOfResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: reviewerCookie } },
    );
    const reviewerViewResult = await reviewerViewOfResponse.json();
    assert.equal(reviewerViewOfResponse.status, 200);
    assert.equal(
      reviewerViewResult.application.customerResponses[0].message,
      "We have provided the requested distributor settlement details.",
    );
    assert.equal(
      reviewerViewResult.application.customerResponses[0].evidenceReferences[0],
      "settlement-file-reference-2026",
    );
    const approvalResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${secondCustomerApplication.id}/decision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          decision: "approved",
          reason: "Application review completed for academic evaluation.",
        }),
      },
    );
    const approvedApplication = await approvalResponse.json();
    assert.equal(approvalResponse.status, 409);
    assert.match(approvedApplication.error, /saved risk assessment/i);
    const applicationAfterBlockedApproval = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: secondCustomer.cookie } },
    );
    const blockedApprovalRecord = (
      await applicationAfterBlockedApproval.json()
    ).application;
    assert.equal(blockedApprovalRecord.policy, null);
    assert.equal(blockedApprovalRecord.reviewOutcome.decision, "needs_clarification");
    /*
     * The customer response resolves the outstanding request, but cannot substitute
     * for the required saved risk assessment and premium calculation.
     */
    const responseAfterApproval = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}/responses`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify({
          message: "This response must not be accepted after approval.",
        }),
      },
    );
    assert.equal(responseAfterApproval.status, 409);
    assert.equal(
      (await responseAfterApproval.json()).error,
      "A reviewer response is not currently requested.",
    );
    const customerViewAfterApproval = await fetch(
      `${baseUrl}/api/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: secondCustomer.cookie } },
    );
    const approvedCustomerView = (await customerViewAfterApproval.json()).application;
    assert.equal(approvedCustomerView.customerResponses.length, 1);
    assert.equal(approvedCustomerView.reviewDecisions.at(-1).decision, "needs_clarification");
    const approvalWithoutResponseResult = await fetch(
      `${baseUrl}/api/box-office/applications`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify(applicationInput()),
      },
    );
    const approvalWithoutResponseApplication =
      (await approvalWithoutResponseResult.json()).application;
    assert.equal(approvalWithoutResponseResult.status, 201);
    for (const decision of [
      {
        decision: "needs_clarification",
        reason: "Please provide the missing release confirmation.",
      },
      {
        decision: "approved",
        reason: "Approved for academic review after file review.",
      },
    ]) {
      const decisionResponse = await fetch(
        `${baseUrl}/api/reviewer/box-office/applications/${approvalWithoutResponseApplication.id}/decision`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: reviewerCookie,
          },
          body: JSON.stringify(decision),
        },
      );
      assert.equal(decisionResponse.status, decision.decision === "approved" ? 409 : 200);
    }
    const responseToSupersededClarification = await fetch(
      `${baseUrl}/api/box-office/applications/${approvalWithoutResponseApplication.id}/responses`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify({
          message: "We are providing the requested release confirmation.",
        }),
      },
    );
    assert.equal(responseToSupersededClarification.status, 201);
    const supersededResponseApplication = (
      await (
        await fetch(
          `${baseUrl}/api/box-office/applications/${approvalWithoutResponseApplication.id}`,
          { headers: { Cookie: secondCustomer.cookie } },
        )
      ).json()
    ).application;
    assert.equal((supersededResponseApplication.customerResponses ?? []).length, 1);
    assert.equal(supersededResponseApplication.reviewDecisions.length, 1);
    const closedReviewerQueue = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications`,
      { headers: { Cookie: reviewerCookie } },
    );
    assert.equal(
      (await closedReviewerQueue.json()).applications.some(
        ({ id }) => id === secondCustomerApplication.id,
      ),
      true,
    );
    const rejectedApplicationResponse = await fetch(
      `${baseUrl}/api/box-office/applications`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: secondCustomer.cookie,
        },
        body: JSON.stringify(applicationInput()),
      },
    );
    const rejectedApplication = (
      await rejectedApplicationResponse.json()
    ).application;
    assert.equal(rejectedApplicationResponse.status, 201);
    const rejectionResponse = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${rejectedApplication.id}/decision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: reviewerCookie,
        },
        body: JSON.stringify({
          decision: "rejected",
          reason: "The submitted evidence does not support this application.",
        }),
      },
    );
    const rejectedDecision = await rejectionResponse.json();
    assert.equal(rejectionResponse.status, 200);
    assert.equal(rejectedDecision.application.status, "declined");
    assert.equal(rejectedDecision.application.policy, null);
    const customerReviewerAccess = await fetch(`${baseUrl}/api/underwriting/box-office/applications`, {
      headers: { Cookie: customer.cookie },
    });
    assert.equal(customerReviewerAccess.status, 403);

    const ownedList = await fetch(`${baseUrl}/api/box-office/applications`, {
      headers: { Cookie: customer.cookie },
    });
    assert.equal((await ownedList.json()).applications.length, 1);
    const persisted = JSON.parse(await readFile(dataFile, "utf8"));
    assert.equal(persisted.boxOfficeApplications.length, 7);
    assert.equal(
      persisted.users.find(({ email }) => email === secondCustomer.user.email).role,
      undefined,
    );
    const persistedApplication = persisted.boxOfficeApplications.find(
      ({ id }) => id === application.id,
    );
    assert.ok(persistedApplication);
    assert.equal(persistedApplication.ownerId, customer.user.id);
    assert.equal(persistedApplication.consent.acceptedAt, application.consent.acceptedAt);
    assert.equal(persistedApplication.policy, null);
    assert.equal(persistedApplication.status, "withdrawn");
    assert.equal(persistedApplication.calculationDrafts.length, 0);
    const persistedDraftApplication = persisted.boxOfficeApplications.find(
      ({ id }) => id === premiumApplicationId,
    );
    assert.equal(persistedDraftApplication.calculationDrafts.length, 1);
    assert.equal(persistedDraftApplication.riskBasedPremiumCalculations.length, 1);
    assert.ok(
      persistedDraftApplication.riskBasedPremiumCalculations.every(
        ({ applicationId, reviewerId, riskAssessment }) =>
          applicationId === premiumApplicationId &&
          reviewerId === reviewerLoginBody.user.id &&
          riskAssessment.id === "RISK-ASSESSED-TEST",
      ),
    );
    assert.ok(
      persistedDraftApplication.auditEvents.some(
        ({ type, actorId }) =>
          type === "risk_based_illustrative_premium_calculated" &&
          actorId === reviewerLoginBody.user.id,
      ),
    );
    assert.equal(
      persistedDraftApplication.calculationDrafts[0].configurationSnapshot.version,
      archivedCalculation.version,
    );
    assert.equal(persistedApplication.reviewDecisions.length >= 3, true);
    const persistedClarificationApplication = persisted.boxOfficeApplications.find(
      ({ id }) => id === secondCustomerApplication.id,
    );
    assert.equal(
      persistedClarificationApplication.customerResponses[0].message,
      "We have provided the requested distributor settlement details.",
    );
    assert.deepEqual(
      persistedClarificationApplication.customerResponses[0].evidenceReferences,
      ["settlement-file-reference-2026"],
    );

    const stopped = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await stopped;
    child = spawn(process.execPath, ["--import", mockMongoPath, serverPath], {
      env: {
        ...process.env,
        CINESHIELD_STORAGE_MODE: "mongodb",
        HOST: "127.0.0.1",
        PORT: String(port),
        CINESHIELD_DATA_FILE: dataFile,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForApi(baseUrl, child);
    const reviewerRelogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "reviewer@example.test",
        password: reviewerPassword,
      }),
    });
    assert.equal(reviewerRelogin.status, 200);
    const reviewerRestartCookie = reviewerRelogin.headers.get("set-cookie").split(";")[0];
    const persistedReviewerApplication = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications/${secondCustomerApplication.id}`,
      { headers: { Cookie: reviewerRestartCookie } },
    );
    const persistedReviewerApplicationResult = await persistedReviewerApplication.json();
    assert.equal(persistedReviewerApplication.status, 200);
    assert.equal(
      persistedReviewerApplicationResult.application.customerResponses[0].message,
      "We have provided the requested distributor settlement details.",
    );
    const policyholderRestartLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "policyholder@example.test",
        password: "policyholder test password",
      }),
    });
    assert.equal(policyholderRestartLogin.status, 200);
    const policyholderRestartCookie =
      policyholderRestartLogin.headers.get("set-cookie").split(";")[0];
    const persistedBilling = await fetch(
      `${baseUrl}/api/box-office/applications/${premiumApplicationId}/billing`,
      { headers: { Cookie: policyholderRestartCookie } },
    );
    assert.equal(persistedBilling.status, 200);
    const persistedBillingResult = await persistedBilling.json();
    assert.equal(persistedBillingResult.billing.status, "paid");
    assert.equal(persistedBillingResult.billing.payments.length, 2);
  } finally {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    if (child.exitCode === null) child.kill("SIGTERM");
    if (child.exitCode === null) await exited;
    await rm(directory, { recursive: true, force: true });
  }
});

test("reviewer registration is development-gated, key-protected and preserves existing records", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cineshield-reviewer-registration-"));
  const dataFile = join(directory, "records.json");
  const registrationKey = "test-only-reviewer-key-4e5f9a2c7d8b1a6c";
  await writeFile(dataFile, JSON.stringify({
    version: 1,
    users: [],
    quotes: [{ id: "existing-production-quote", ownerId: "existing-customer" }],
    boxOfficeApplications: [{
      id: "existing-box-office-application",
      ownerId: "existing-customer",
      status: "submitted",
      revenueStreams: [],
    }],
    boxOfficeCalculationConfigurations: [],
  }));
  let baseUrl;
  let child;

  async function startApi(environment) {
    const port = await unusedPort();
    baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ["--import", mockMongoPath, serverPath], {
      env: {
        ...process.env,
        CINESHIELD_STORAGE_MODE: "mongodb",
        HOST: "127.0.0.1",
        PORT: String(port),
        CINESHIELD_DATA_FILE: dataFile,
        NODE_ENV: "test",
        ENABLE_REVIEWER_REGISTRATION: "false",
        REVIEWER_REGISTRATION_KEY: "",
        ...environment,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let startupOutput = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { startupOutput += chunk; });
    try {
      await waitForApi(baseUrl, child);
    } catch (error) {
      throw new Error(`${error.message} ${startupOutput}`.trim());
    }
  }

  async function stopApi() {
    if (!child || child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await exited;
  }

  try {
    await startApi({});
    const disabledResponse = await fetch(`${baseUrl}/api/auth/reviewer-register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(disabledResponse.status, 403);
    assert.equal(
      (await disabledResponse.json()).error,
      "Reviewer registration is disabled in this environment.",
    );
    await stopApi();

    await startApi({
      NODE_ENV: "production",
      ENABLE_REVIEWER_REGISTRATION: "true",
      REVIEWER_REGISTRATION_KEY: registrationKey,
    });
    const productionDisabledResponse = await fetch(
      `${baseUrl}/api/auth/reviewer-register`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    assert.equal(productionDisabledResponse.status, 403);
    await stopApi();

    await startApi({
      NODE_ENV: "development",
      ENABLE_REVIEWER_REGISTRATION: "true",
      REVIEWER_REGISTRATION_KEY: registrationKey,
    });
    const invalidKeyResponse = await fetch(`${baseUrl}/api/auth/reviewer-register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Local Reviewer",
        email: "reviewer-local@example.test",
        password: "Strong-Reviewer-Password-2026",
        registrationKey: "incorrect-registration-key",
      }),
    });
    assert.equal(invalidKeyResponse.status, 403);
    assert.equal(
      (await invalidKeyResponse.json()).error,
      "Reviewer registration key is incorrect.",
    );

    const weakPasswordResponse = await fetch(
      `${baseUrl}/api/auth/reviewer-register`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Local Reviewer",
          email: "reviewer-local@example.test",
          password: "onlylowercasepassword",
          registrationKey,
        }),
      },
    );
    assert.equal(weakPasswordResponse.status, 422);

    const publicRegistration = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "customer-local@example.test",
        password: "correct horse battery staple",
        role: "reviewer",
      }),
    });
    const customerRegistrationBody = await publicRegistration.json();
    assert.equal(publicRegistration.status, 201);
    assert.equal(customerRegistrationBody.user.role, "customer");
    assert.equal("passwordHash" in customerRegistrationBody, false);
    assert.equal("passwordSalt" in customerRegistrationBody, false);
    const customerCookie = publicRegistration.headers.get("set-cookie").split(";")[0];
    const customerReviewerApi = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications`,
      { headers: { Cookie: customerCookie } },
    );
    assert.equal(customerReviewerApi.status, 403);

    const reviewerResponse = await fetch(
      `${baseUrl}/api/auth/reviewer-register`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Local Reviewer",
          email: "reviewer-local@example.test",
          password: "Strong-Reviewer-Password-2026",
          registrationKey,
          role: "admin",
        }),
      },
    );
    const reviewerBody = await reviewerResponse.json();
    assert.equal(reviewerResponse.status, 201);
    assert.equal(reviewerBody.user.role, "reviewer");
    assert.equal(reviewerBody.user.displayName, "Local Reviewer");
    assert.equal("passwordHash" in reviewerBody, false);
    assert.equal("passwordSalt" in reviewerBody, false);
    assert.equal(JSON.stringify(reviewerBody).includes(registrationKey), false);
    const reviewerCookie = reviewerResponse.headers.get("set-cookie").split(";")[0];
    const authenticatedReviewer = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: reviewerCookie },
    });
    assert.equal((await authenticatedReviewer.json()).user.role, "reviewer");
    const reviewerApi = await fetch(
      `${baseUrl}/api/reviewer/box-office/applications`,
      { headers: { Cookie: reviewerCookie } },
    );
    assert.equal(reviewerApi.status, 200);

    const duplicateResponse = await fetch(
      `${baseUrl}/api/auth/reviewer-register`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Duplicate Reviewer",
          email: "REVIEWER-LOCAL@example.test",
          password: "Strong-Reviewer-Password-2026",
          registrationKey,
        }),
      },
    );
    assert.equal(duplicateResponse.status, 409);
    assert.equal(JSON.stringify(await duplicateResponse.json()).includes(registrationKey), false);

    const persisted = JSON.parse(await readFile(dataFile, "utf8"));
    assert.equal(persisted.users.length, 2);
    assert.equal(
      persisted.users.find(({ email }) => email === "reviewer-local@example.test").role,
      "reviewer",
    );
    assert.equal(persisted.quotes[0].id, "existing-production-quote");
    assert.equal(
      persisted.boxOfficeApplications[0].id,
      "existing-box-office-application",
    );
    assert.equal(JSON.stringify(persisted).includes(registrationKey), false);
  } finally {
    await stopApi();
    await rm(directory, { recursive: true, force: true });
  }
});
