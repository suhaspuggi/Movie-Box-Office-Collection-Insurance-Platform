import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));
const mockMongoPath = new URL("../test-mocks/mockMongoConnection.js", import.meta.url).href;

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
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      await delay(50);
    }
  }
  throw new Error("Quote API did not become ready.");
}

function quoteInput() {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 2);
  const start = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 29);
  return {
    planSlug: "production-basic",
    applicantName: "Asha Producer",
    applicantEmail: "asha@example.test",
    applicantPhone: "+91 98765 43210",
    productionTitle: "North Star",
    productionCompany: "Example Films",
    productionBudgetRupees: 5000000,
    productionStartDate: start,
    productionEndDate: date.toISOString().slice(0, 10),
    productionType: "feature_film",
    shootingLocation: "Mumbai studio",
    locationRisk: "controlled_studio",
    activities: ["standard_filming"],
    equipmentInventory: [
      {
        description: "Camera package",
        ownership: "rented",
        declaredValueRupees: 500000,
        serialNumber: "CAM-2026-001",
        locationSecurity: "Locked equipment room",
      },
    ],
    securityLevel: "documented_controls",
    securitySummary: "Locked storage with sign-in/out inventory records.",
    priorLossHistory: "none",
    priorLossDetails: "",
    requestedEquipmentLimitRupees: 500000,
    requestedExtraExpenseLimitRupees: 100000,
  };
}

function consentedInput(input, config, submissionId = randomUUID()) {
  return {
    ...input,
    termsVersion: config.termsVersion,
    acknowledgements: config.requiredAcknowledgements.map(({ id }) => id),
    submissionId,
  };
}

test("API estimates, persists and scopes production quote requests", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cineshield-api-test-"));
  const port = await unusedPort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataFile = join(directory, "records.json");
  const child = spawn(process.execPath, ["--import", mockMongoPath, serverPath], {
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
  child.stderr.on("data", (chunk) => {
    startupOutput += chunk;
  });

  try {
    try {
      await waitForApi(baseUrl, child);
    } catch (error) {
      throw new Error(`${error.message} ${startupOutput}`.trim());
    }
    const historicalFilmsResponse = await fetch(`${baseUrl}/api/historical-films`);
    assert.equal(historicalFilmsResponse.status, 200);
    assert.deepEqual(await historicalFilmsResponse.json(), { films: [] });

    const unauthorizedRiskAnalysis = await fetch(`${baseUrl}/api/risk-analysis`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productionBudget: 1000000 }),
    });
    assert.equal(unauthorizedRiskAnalysis.status, 401);
    const unauthorizedTmdbSearch = await fetch(
      `${baseUrl}/api/tmdb/movies/search?query=Kantara`,
    );
    assert.equal(unauthorizedTmdbSearch.status, 401);

    const unauthorizedHistoricalFilmCreate = await fetch(
      `${baseUrl}/api/historical-films`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Test Film",
          releaseYear: 2020,
          productionBudget: 1000000,
          dataSource: "manual",
        }),
      },
    );
    assert.equal(unauthorizedHistoricalFilmCreate.status, 401);

    const configResponse = await fetch(`${baseUrl}/api/production/config`);
    const config = await configResponse.json();
    assert.equal(config.plans.length, 3);
    assert.equal(config.deductibleExample.eligiblePaymentBeforeOtherAdjustmentsRupees, 140000);
    assert.equal(config.plans[0].equipmentLimitRupees, 1000000);
    assert.equal(config.plans[0].extraExpenseLimitRupees, 200000);
    assert.ok(config.requiredAcknowledgements.length >= 5);

    const input = quoteInput();
    const anonymousSubmission = await fetch(`${baseUrl}/api/quotes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(consentedInput(input, config)),
    });
    assert.equal(anonymousSubmission.status, 401);

    const estimateResponse = await fetch(`${baseUrl}/api/quotes/estimate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const estimate = await estimateResponse.json();
    assert.equal(estimateResponse.status, 200);
    assert.ok(estimate.premiumEstimate.estimatedPremiumRupees > 0);
    assert.equal(estimate.statusOnSubmission, "submitted_for_review");

    const boxOfficeConfigResponse = await fetch(`${baseUrl}/api/box-office/config`);
    const boxOfficeConfig = await boxOfficeConfigResponse.json();
    assert.equal(boxOfficeConfigResponse.status, 200);
    assert.equal(boxOfficeConfig.thresholdPercentage, 0.49);
    assert.equal(boxOfficeConfig.budgetShareCapPercentage, 0.2);
    assert.equal(boxOfficeConfig.basePremiumRate, 0.05);
    assert.equal(boxOfficeConfig.productPayoutCapRupees, null);
    assert.equal(boxOfficeConfig.paymentProviderConfigured, false);

    const boxOfficeResponse = await fetch(`${baseUrl}/api/box-office/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(boxOfficeResponse.status, 401);

    const invalidResponse = await fetch(`${baseUrl}/api/quotes/estimate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...input,
        equipmentInventory: [
          {
            description: "Camera package",
            ownership: "rented",
            declaredValueRupees: 1100000,
          },
        ],
        requestedEquipmentLimitRupees: 1000000,
      }),
    });
    const invalid = await invalidResponse.json();
    assert.equal(invalidResponse.status, 422);
    assert.ok(invalid.validationErrors.some((message) => message.includes("exceeds this plan")));

    const registration = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "producer@example.test", password: "correct horse battery" }),
    });
    assert.equal(registration.status, 201);
    const registrationData = await registration.json();
    const cookie = registration.headers.get("set-cookie").split(";")[0];

    const customerHistoricalFilmCreate = await fetch(
      `${baseUrl}/api/historical-films`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({
          title: "Test Film",
          releaseYear: 2020,
          productionBudget: 1000000,
          dataSource: "manual",
        }),
      },
    );
    assert.equal(customerHistoricalFilmCreate.status, 403);

    const customerRiskAnalysis = await fetch(`${baseUrl}/api/risk-analysis`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ productionBudget: 1000000 }),
    });
    assert.equal(customerRiskAnalysis.status, 403);
    const customerTmdbSearch = await fetch(
      `${baseUrl}/api/tmdb/movies/search?query=Kantara`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(customerTmdbSearch.status, 403);

    const missingConsentResponse = await fetch(`${baseUrl}/api/quotes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        ...input,
        termsVersion: config.termsVersion,
        acknowledgements: [],
        submissionId: randomUUID(),
      }),
    });
    assert.equal(missingConsentResponse.status, 422);
    assert.ok(
      (await missingConsentResponse.json()).validationErrors.some((message) =>
        message.includes("acknowledgements"),
      ),
    );

    const invalidConsentResponse = await fetch(`${baseUrl}/api/quotes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        ...consentedInput(input, config),
        acknowledgements: ["invented_consent"],
      }),
    });
    assert.equal(invalidConsentResponse.status, 422);

    const outdatedTermsResponse = await fetch(`${baseUrl}/api/quotes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        ...consentedInput(input, config),
        termsVersion: "retired-terms-version",
      }),
    });
    assert.equal(outdatedTermsResponse.status, 422);

    const submittedInput = consentedInput(input, config);
    const savedResponse = await fetch(`${baseUrl}/api/quotes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        ...submittedInput,
        premiumEstimate: { estimatedPremiumRupees: 1 },
      }),
    });
    const saved = await savedResponse.json();
    assert.equal(savedResponse.status, 201);
    assert.equal(saved.quote.status, "submitted_for_review");
    assert.ok(saved.quote.id.startsWith("CS-"));
    assert.equal(saved.quote.premiumEstimate.estimatedPremiumRupees, estimate.premiumEstimate.estimatedPremiumRupees);
    assert.equal(saved.quote.consent.termsVersion, config.termsVersion);
    assert.equal(saved.quote.consent.acknowledgements.length, config.requiredAcknowledgements.length);
    assert.ok(saved.quote.consent.acceptedAt);
    assert.ok(
      saved.quote.consent.acknowledgements.every(
        ({ acceptedAt }) => acceptedAt === saved.quote.consent.acceptedAt,
      ),
    );
    const customerDashboardResponse = await fetch(`${baseUrl}/api/customer/dashboard`, {
      headers: { Cookie: cookie },
    });
    const customerDashboard = await customerDashboardResponse.json();
    assert.equal(customerDashboardResponse.status, 200);
    assert.equal(customerDashboard.summary.activePolicies, 0);
    assert.equal(customerDashboard.quotes.length, 1);
    assert.equal(customerDashboard.quotes[0].id, saved.quote.id);
    assert.equal(customerDashboard.user.displayName, input.applicantName);
    assert.equal(customerDashboard.quotes[0].inputs.applicantPhone, input.applicantPhone);
    assert.equal(customerDashboard.quotes[0].inputs.productionCompany, input.productionCompany);
    assert.equal(customerDashboard.quotes[0].premiumEstimate.estimatedPremiumRupees, saved.quote.premiumEstimate.estimatedPremiumRupees);

    const duplicateResponse = await fetch(`${baseUrl}/api/quotes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(submittedInput),
    });
    assert.equal(duplicateResponse.status, 409);

    const ownedListResponse = await fetch(`${baseUrl}/api/quotes`, {
      headers: { Cookie: cookie },
    });
    const ownedList = await ownedListResponse.json();
    assert.equal(ownedList.quotes.length, 1);
    assert.equal(ownedList.quotes[0].id, saved.quote.id);

    const quoteStore = JSON.parse(await readFile(dataFile, "utf8"));
    assert.equal(quoteStore.quotes.length, 1);
    assert.equal(quoteStore.quotes[0].audit.ratingConfigVersion, "academic-prototype-v1");
    assert.equal(quoteStore.quotes[0].audit.termsVersion, config.termsVersion);
    assert.equal(quoteStore.quotes[0].ownerId, registrationData.user.id);
    assert.deepEqual(
      quoteStore.quotes[0].consent.acknowledgements.map(({ id }) => id),
      config.requiredAcknowledgements.map(({ id }) => id),
    );
    assert.equal(quoteStore.quotes[0].consent.configuration.plan.equipmentLimitRupees, 1000000);
    assert.equal(quoteStore.quotes[0].consent.configuration.deductibles.equipmentRupees, 10000);
    assert.ok(
      quoteStore.quotes[0].consent.configuration.terms.potentialExclusions.length > 0,
    );
    assert.equal(
      quoteStore.quotes[0].consent.configuration.terms.extraExpenseWaitingPeriodDays,
      null,
    );

    const secondRegistration = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "other@example.test", password: "another strong password" }),
    });
    assert.equal(secondRegistration.status, 201);
    const otherCookie = secondRegistration.headers.get("set-cookie").split(";")[0];
    const otherOwnerResponse = await fetch(
      `${baseUrl}/api/quotes/${saved.quote.id}`,
      { headers: { Cookie: otherCookie } },
    );
    assert.equal(otherOwnerResponse.status, 404);
    const otherDashboardResponse = await fetch(`${baseUrl}/api/customer/dashboard`, {
      headers: { Cookie: otherCookie },
    });
    const otherDashboard = await otherDashboardResponse.json();
    assert.equal(otherDashboardResponse.status, 200);
    assert.equal(otherDashboard.quotes.length, 0);
    assert.equal(otherDashboard.applications.length, 0);
    assert.equal(otherDashboard.policies.length, 0);

    const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(logoutResponse.status, 200);
    const unownedResponse = await fetch(`${baseUrl}/api/quotes/${saved.quote.id}`);
    assert.equal(unownedResponse.status, 401);
    const signedOutDashboard = await fetch(`${baseUrl}/api/customer/dashboard`, {
      headers: { Cookie: cookie },
    });
    assert.equal(signedOutDashboard.status, 401);
  } finally {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    if (child.exitCode === null) child.kill("SIGTERM");
    if (child.exitCode === null) await exited;
    await rm(directory, { recursive: true, force: true });
  }
});
