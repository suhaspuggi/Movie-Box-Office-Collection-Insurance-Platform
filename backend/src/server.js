import { createServer } from "node:http";
import dotenv from "dotenv";
import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { boxOfficeConfig } from "../../frontend/src/coverageData.js";
import { hasOutstandingBoxOfficeClarification } from "../../frontend/src/boxOfficeApplicationStatus.js";
import { connectDB } from "./db.js";
import { handleHistoricalFilmRequest } from "./routes/historicalFilmRoutes.js";
import { handleRiskAnalysisRequest } from "./routes/riskAnalysisRoutes.js";
import { calculateRiskBasedPremium } from "./premiumCalculation.js";
import { handleTmdbRequest } from "./routes/tmdbRoutes.js";
import { createTmdbService } from "./tmdbService.js";
import {
  createMovieFinancialDataService,
  movieFinancialConfigFromEnvironment,
} from "./movieFinancialDataService.js";
import {
  assessUnderwriting,
  calculatePremiumEstimate,
  createRatingSnapshot,
  publicProductionConfig,
  validateQuoteAcknowledgements,
  validateProductionQuote,
} from "./quoteModel.js";
import {
  appendAuditEvent,
  assessApplicationReviewFlags,
  boxOfficePublicConfig,
  canIssuePolicy,
  calculateIllustrativePayout,
  calculateRevenueShortfall,
  calculateVerifiedEligibleRevenue,
  classifyReleaseDateChange,
  createApplicationDocumentChecklist,
  findReleaseConflicts,
  getApplicationDeadlines,
  isUnderwriter,
  isValidStatus,
  parseCalendarDate,
  reviewBoxOfficeRevenueEntry,
  setDocumentReview,
  validateBoxOfficeApplication,
} from "./boxOfficeModel.js";

const backendDirectory = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(backendDirectory, "..", ".env"), quiet: true });
const tmdbService = createTmdbService();
const movieFinancialDataService = createMovieFinancialDataService({
  financialConfig: movieFinancialConfigFromEnvironment(),
});

const storePath =
  process.env.CINESHIELD_DATA_FILE ??
  join(backendDirectory, "..", "data", "records.json");
const port = Number(process.env.PORT ?? 4174);
const host = process.env.HOST ?? "127.0.0.1";
const maximumRequestBytes = 1024 * 1024;
const sessionLifetimeSeconds = 8 * 60 * 60;
const sessions = new Map();
const loginAttempts = new Map();
let store;
let writeQueue = Promise.resolve();

function safeUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role ?? "customer",
    displayName: user.name ?? null,
  };
}

async function loadStore() {
  try {
    const parsed = JSON.parse(await readFile(storePath, "utf8"));
    if (
      parsed?.version !== 1 ||
      !Array.isArray(parsed.users) ||
      !Array.isArray(parsed.quotes)
    ) {
      throw new Error("Stored quote data has an unsupported format.");
    }
    if (!Array.isArray(parsed.boxOfficeApplications)) {
      parsed.boxOfficeApplications = [];
    }
    if (!Array.isArray(parsed.boxOfficeCalculationConfigurations)) {
      parsed.boxOfficeCalculationConfigurations = [];
    }
    addCalculationConfiguration(parsed.boxOfficeCalculationConfigurations);
    for (const application of parsed.boxOfficeApplications) {
      if (!Array.isArray(application.revenueStreams)) {
        throw new Error("Stored Box Office application has an invalid revenue schedule.");
      }
      for (const stream of application.revenueStreams) {
        stream.id ??= randomUUID();
        stream.acceptanceStatus ??= "pending_human_review";
        stream.reviewerAcceptedNetRevenueRupees ??= null;
        stream.verificationStatus ??= "not_verified";
        stream.verifiedNetProducerRevenueRupees ??= null;
        stream.reviewHistory ??= [];
      }
      application.calculationDrafts ??= [];
      application.reviewDecisions ??= [];
    }
    return parsed;
  } catch (error) {
    if (error.code === "ENOENT") {
      const store = {
        version: 1,
        users: [],
        quotes: [],
        boxOfficeApplications: [],
        boxOfficeCalculationConfigurations: [],
      };
      addCalculationConfiguration(store.boxOfficeCalculationConfigurations);
      return store;
    }
    throw error;
  }
}

function addCalculationConfiguration(configurations) {
  const configuration = structuredClone(boxOfficeConfig.calculation);
  const existing = configurations.find(({ version }) => version === configuration.version);
  if (existing) {
    if (JSON.stringify(existing.configuration) !== JSON.stringify(configuration)) {
      throw new Error(`Box Office calculation configuration version "${configuration.version}" has been changed in place.`);
    }
    return;
  }
  configurations.push({
    version: configuration.version,
    configuration,
    recordedAt: new Date().toISOString(),
  });
}

function persistStore() {
  const contents = JSON.stringify(store, null, 2);
  writeQueue = writeQueue.then(async () => {
    await mkdir(dirname(storePath), { recursive: true });
    const temporaryPath = `${storePath}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, contents, { encoding: "utf8", mode: 0o600 });
    await rename(temporaryPath, storePath);
  });
  return writeQueue;
}

function sendJson(response, status, payload, headers = {}) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

function isJsonObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readJson(request) {
  const contentType = request.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw Object.assign(new Error("Content-Type must be application/json."), {
      status: 415,
    });
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maximumRequestBytes) {
      throw Object.assign(new Error("Request body is too large."), {
        status: 413,
      });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must contain valid JSON."), {
      status: 400,
    });
  }
}

function parseCookies(header = "") {
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf("=");
        return separator === -1
          ? [part, ""]
          : [part.slice(0, separator), part.slice(separator + 1)];
      }),
  );
}

function cookieHeader(token, request) {
  const secure =
    request.socket.encrypted ||
    request.headers["x-forwarded-proto"] === "https";
  return [
    `cineshield_session=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/api",
    `Max-Age=${sessionLifetimeSeconds}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

function currentUser(request) {
  const token = parseCookies(request.headers.cookie).cineshield_session;
  const session = token && sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return store.users.find((user) => user.id === session.userId) ?? null;
}

function setSession(response, request, user) {
  const token = randomBytes(32).toString("base64url");
  sessions.set(token, {
    userId: user.id,
    expiresAt: Date.now() + sessionLifetimeSeconds * 1000,
  });
  response.setHeader("Set-Cookie", cookieHeader(token, request));
}

function clearSession(request, response) {
  const token = parseCookies(request.headers.cookie).cineshield_session;
  if (token) sessions.delete(token);
  response.setHeader(
    "Set-Cookie",
    `cineshield_session=; HttpOnly; SameSite=Lax; Path=/api; Max-Age=0${
      request.socket.encrypted ? "; Secure" : ""
    }`,
  );
}

function consumeLoginAttempt(request) {
  const key = request.socket.remoteAddress ?? "unknown";
  const now = Date.now();
  const attempts = loginAttempts.get(key) ?? { count: 0, resetAt: now + 15 * 60 * 1000 };
  if (attempts.resetAt <= now) {
    attempts.count = 0;
    attempts.resetAt = now + 15 * 60 * 1000;
  }
  attempts.count += 1;
  loginAttempts.set(key, attempts);
  return attempts.count <= 12;
}

function validEmail(value) {
  return (
    typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  );
}

function passwordDigest(password, salt) {
  return scryptSync(password, salt, 64);
}

function validReviewerPassword(password) {
  if (typeof password !== "string" || password.length < 12 || password.length > 200) {
    return false;
  }
  const categories = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];
  return categories.filter(Boolean).length >= 3;
}

async function register(request, response) {
  if (!consumeLoginAttempt(request)) {
    sendJson(response, 429, { error: "Too many account attempts. Try again later." });
    return;
  }
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body) || !validEmail(body.email)) {
    sendJson(response, 422, { error: "Enter a valid email address." });
    return;
  }
  if (
    typeof body.password !== "string" ||
    body.password.length < 12 ||
    body.password.length > 200
  ) {
    sendJson(response, 422, {
      error: "Password must be between 12 and 200 characters.",
    });
    return;
  }
  const email = body.email.trim().toLowerCase();
  if (store.users.some((user) => user.email === email)) {
    sendJson(response, 409, {
      error: "An account already exists for that email. Sign in instead.",
    });
    return;
  }
  const salt = randomBytes(16).toString("hex");
  const user = {
    id: randomUUID(),
    email,
    passwordSalt: salt,
    passwordHash: passwordDigest(body.password, salt).toString("hex"),
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);
  try {
    await persistStore();
  } catch (error) {
    store.users = store.users.filter((candidate) => candidate.id !== user.id);
    throw error;
  }
  setSession(response, request, user);
  sendJson(response, 201, { user: safeUser(user) });
}

async function registerReviewer(request, response) {
  const registrationKey = process.env.REVIEWER_REGISTRATION_KEY;
  const enabled =
    process.env.NODE_ENV === "development" &&
    process.env.ENABLE_REVIEWER_REGISTRATION === "true" &&
    typeof registrationKey === "string" &&
    Buffer.byteLength(registrationKey, "utf8") >= 32;
  if (!enabled) {
    sendJson(response, 403, {
      error: "Reviewer registration is disabled in this environment.",
    });
    return;
  }
  if (!consumeLoginAttempt(request)) {
    sendJson(response, 429, { error: "Too many account attempts. Try again later." });
    return;
  }
  const body = await readJson(request);
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    typeof body.name !== "string" ||
    body.name.trim().length < 2 ||
    body.name.trim().length > 100 ||
    !validEmail(body.email)
  ) {
    sendJson(response, 422, {
      error: "Enter a full name (2 to 100 characters) and a valid email address.",
    });
    return;
  }
  if (!validReviewerPassword(body.password)) {
    sendJson(response, 422, {
      error: "Password must be 12 to 200 characters and include at least three of lowercase, uppercase, number, and symbol.",
    });
    return;
  }
  if (
    typeof body.registrationKey !== "string" ||
    body.registrationKey.length > 512
  ) {
    sendJson(response, 403, { error: "Reviewer registration key is incorrect." });
    return;
  }
  const suppliedKey = Buffer.from(body.registrationKey, "utf8");
  const expectedKey = Buffer.from(registrationKey, "utf8");
  if (
    suppliedKey.length !== expectedKey.length ||
    !timingSafeEqual(suppliedKey, expectedKey)
  ) {
    sendJson(response, 403, { error: "Reviewer registration key is incorrect." });
    return;
  }

  const email = body.email.trim().toLowerCase();
  if (store.users.some((user) => user.email === email)) {
    sendJson(response, 409, {
      error: "An account already exists for that email. Sign in instead.",
    });
    return;
  }
  const salt = randomBytes(16).toString("hex");
  const user = {
    id: randomUUID(),
    name: body.name.trim(),
    email,
    role: "reviewer",
    passwordSalt: salt,
    passwordHash: passwordDigest(body.password, salt).toString("hex"),
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);
  try {
    await persistStore();
  } catch (error) {
    store.users = store.users.filter((candidate) => candidate.id !== user.id);
    throw error;
  }
  setSession(response, request, user);
  sendJson(response, 201, { user: safeUser(user) });
}

async function login(request, response, { reviewerOnly = false } = {}) {
  if (!consumeLoginAttempt(request)) {
    sendJson(response, 429, { error: "Too many account attempts. Try again later." });
    return;
  }
  const body = await readJson(request);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const user = store.users.find((candidate) => candidate.email === email);
  const password =
    typeof body?.password === "string" && body.password.length <= 200
      ? body.password
      : "";
  const salt = user?.passwordSalt ?? randomBytes(16).toString("hex");
  const expected = user
    ? Buffer.from(user.passwordHash, "hex")
    : passwordDigest("invalid credential attempt", salt);
  const actual = passwordDigest(password, salt);
  const passwordMatches =
    expected.length === actual.length && timingSafeEqual(expected, actual);
  if (!user || !passwordMatches) {
    sendJson(response, 401, { error: "Email or password is incorrect." });
    return;
  }
  if (reviewerOnly && !isUnderwriter(user)) {
    sendJson(response, 403, { error: "Reviewer access required." });
    return;
  }
  setSession(response, request, user);
  sendJson(response, 200, { user: safeUser(user) });
}

function createReference() {
  const year = new Date().getUTCFullYear();
  return `CS-${year}-${randomBytes(5).toString("hex").toUpperCase()}`;
}

async function createQuote(request, response, user) {
  const body = await readJson(request);
  const validation = validateProductionQuote(body);
  const consentValidation = validateQuoteAcknowledgements(body);
  const errors = [...validation.errors, ...consentValidation.errors];
  if (
    typeof body?.submissionId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.submissionId)
  ) {
    errors.push("Quote submission identifier is required and must be a UUID.");
  }
  if (errors.length > 0) {
    sendJson(response, 422, {
      error: "Review the quote details.",
      validationErrors: errors,
    });
    return;
  }

  if (
    body.submissionId &&
    store.quotes.some(
      (quote) =>
        quote.ownerId === user.id &&
        quote.submissionId === body.submissionId,
    )
  ) {
    sendJson(response, 409, {
      error: "This quote submission has already been received.",
    });
    return;
  }

  const values = validation.value;
  const premiumEstimate = calculatePremiumEstimate(values);
  const underwritingReasons = assessUnderwriting(values);
  const consentAcceptedAt = new Date().toISOString();
  const ratingSnapshot = createRatingSnapshot(values);
  const quote = {
    id: createReference(),
    ownerId: user.id,
    submissionId: body.submissionId,
    product: "production",
    planSlug: values.plan.slug,
    status: "submitted_for_review",
    createdAt: new Date().toISOString(),
    inputs: values,
    premiumEstimate,
    underwriting: {
      status: "human_review_required",
      reasons: underwritingReasons,
    },
    consent: {
      product: "production",
      planSlug: values.plan.slug,
      termsVersion: consentValidation.value.termsVersion,
      acknowledgements: consentValidation.value.acknowledgements.map((id) => ({
        id,
        acceptedAt: consentAcceptedAt,
      })),
      acceptedAt: consentAcceptedAt,
      configuration: {
        plan: ratingSnapshot.plan,
        deductibles: ratingSnapshot.deductibles,
        terms: ratingSnapshot.terms,
        ratingConfigVersion: premiumEstimate.ratingConfigVersion,
      },
    },
    audit: {
      termsVersion: consentValidation.value.termsVersion,
      ratingConfigVersion: premiumEstimate.ratingConfigVersion,
      configuration: ratingSnapshot,
      calculatedAt: new Date().toISOString(),
    },
  };
  store.quotes.push(quote);
  try {
    await persistStore();
  } catch (error) {
    store.quotes = store.quotes.filter((candidate) => candidate.id !== quote.id);
    throw error;
  }
  const { ownerId, audit, ...publicQuote } = quote;
  sendJson(response, 201, { quote: publicQuote });
}

async function estimateQuote(request, response) {
  const body = await readJson(request);
  const validation = validateProductionQuote(body);
  if (validation.errors.length > 0) {
    sendJson(response, 422, {
      error: "Review the quote details.",
      validationErrors: validation.errors,
    });
    return;
  }
  const values = validation.value;
  sendJson(response, 200, {
    premiumEstimate: calculatePremiumEstimate(values),
    underwritingReasons: assessUnderwriting(values),
    statusOnSubmission: "submitted_for_review",
  });
}

function publicQuote(quote) {
  const { ownerId, audit, ...result } = quote;
  return result;
}

function publicBoxOfficeApplication(application) {
  const { ownerId, ...result } = application;
  return result;
}

function currentApplicationBudget(application) {
  return application.approvedProductionBudgetRupees ??
    application.film?.productionBudgetRupees;
}

function createSavedRiskPremiumCalculation(application, reviewer, calculatedAt) {
  const riskAssessment = application.riskAssessments?.at(-1);
  if (!riskAssessment || riskAssessment.applicationId !== application.id) {
    throw Object.assign(
      new Error("Run and save a valid risk assessment for this application before calculating a premium."),
      { status: 409 },
    );
  }
  const calculation = calculateRiskBasedPremium({
    approvedProductionBudgetRupees: currentApplicationBudget(application),
    riskAssessment,
  });
  return {
    id: randomUUID(),
    applicationId: application.id,
    ...calculation,
    configurationSnapshot: structuredClone(boxOfficeConfig.riskBasedPremium),
    calculatedAt,
    reviewerId: reviewer.id,
  };
}

function createPolicySnapshot(application, premiumCalculation, reviewer, issuedAt) {
  const acceptedRevenueStreams = application.revenueStreams
    .filter((stream) => stream.acceptanceStatus === "accepted")
    .map((stream) => ({
      id: stream.id,
      category: stream.category,
      classification: stream.classification,
      currency: stream.currency,
      acceptedNetRevenueRupees: stream.reviewerAcceptedNetRevenueRupees,
      evidenceReference: stream.evidenceReference,
      acceptedAt: stream.reviewHistory?.at(-1)?.occurredAt ?? null,
    }));
  const exclusionTerms = boxOfficeConfig.terms.filter(({ heading }) =>
    /exclusions/i.test(heading),
  );
  const policyNumber =
    `CS-BO-${new Date(issuedAt).getUTCFullYear()}-${randomBytes(5).toString("hex").toUpperCase()}`;
  const financialSnapshot = {
    approvedProductionBudgetRupees:
      premiumCalculation.approvedProductionBudgetRupees,
    revenueThresholdRupees: premiumCalculation.revenueThresholdRupees,
    insuredLimitRupees: premiumCalculation.insuredLimitRupees,
    basePremiumRate: premiumCalculation.basePremiumRate,
    basePremiumRupees: premiumCalculation.basePremiumRupees,
    riskLoadingRate: premiumCalculation.riskLoadingRate,
    riskLoadingPremiumRupees: premiumCalculation.riskLoadingPremiumRupees,
    totalPremiumRupees: premiumCalculation.totalPremiumRupees,
    currency: premiumCalculation.currency,
    configurationVersion: premiumCalculation.configurationVersion,
    configurationSnapshot: structuredClone(
      premiumCalculation.configurationSnapshot,
    ),
    riskAssessment: structuredClone(premiumCalculation.riskAssessment),
  };
  return {
    id: policyNumber,
    policyNumber,
    status: "issued",
    issuedAt,
    issuedBy: reviewer.id,
    activeAt: null,
    movieReleaseDate: application.release.theatricalDate,
    approvedProductionBudgetRupees:
      financialSnapshot.approvedProductionBudgetRupees,
    revenueThresholdRupees: financialSnapshot.revenueThresholdRupees,
    insuredLimitRupees: financialSnapshot.insuredLimitRupees,
    premiumRupees: financialSnapshot.totalPremiumRupees,
    currency: financialSnapshot.currency,
    financialSnapshot,
    acceptedRevenueStreams,
    policyTerms: {
      version: boxOfficeConfig.termsVersion,
      terms: structuredClone(boxOfficeConfig.terms),
      unresolvedTerms: structuredClone(boxOfficeConfig.unresolvedTerms),
      exclusions: structuredClone(exclusionTerms),
    },
    billingRules: {
      status: application.payment?.status ?? "not_configured",
      paymentProviderConfigured: boxOfficeConfig.paymentProviderConfigured,
      installments: "not_configured",
      paymentTerms: "not_configured",
    },
    claimRules: {
      status: "human_review_required",
      claimSteps: structuredClone(boxOfficeConfig.proposedClaimSteps),
      coverageTrigger: boxOfficeConfig.coverageTrigger,
      payoutFormula: boxOfficeConfig.payoutFormula,
      deductible: "not_configured",
    },
    snapshot: {
      issuedAt,
      movieReleaseDate: application.release.theatricalDate,
      financial: financialSnapshot,
      acceptedRevenueStreams: structuredClone(acceptedRevenueStreams),
      policyTerms: {
        version: boxOfficeConfig.termsVersion,
        terms: structuredClone(boxOfficeConfig.terms),
        unresolvedTerms: structuredClone(boxOfficeConfig.unresolvedTerms),
        exclusions: structuredClone(exclusionTerms),
      },
      billingRules: {
        status: application.payment?.status ?? "not_configured",
        installments: "not_configured",
        paymentTerms: "not_configured",
      },
      claimRules: {
        status: "human_review_required",
        coverageTrigger: boxOfficeConfig.coverageTrigger,
        payoutFormula: boxOfficeConfig.payoutFormula,
        deductible: "not_configured",
      },
    },
  };
}

function policyIsIssued(policy, recordStatus) {
  return Boolean(
    policy &&
    ["issued", "active", "policy_issued"].includes(policy.status) &&
    ["policy_issued", "active"].includes(recordStatus),
  );
}

function getCustomerPolicies(applications, quotes) {
  return [
    ...applications
      .filter((application) => policyIsIssued(application.policy, application.status))
      .map((application) => {
        const policy = application.policy;
        const payment = policy.billing ?? application.payment;
        const premiumRupees =
          policy.financialSnapshot?.totalPremiumRupees ??
          policy.snapshot?.financial?.totalPremiumRupees ??
          policy.premiumRupees ??
          policy.premiumAmountRupees;
        const paidAmountRupees = payment?.paidAmountRupees;
        const billing =
          payment && payment.status !== "not_configured"
            ? {
                ...payment,
                ...(Number.isSafeInteger(premiumRupees) &&
                Number.isSafeInteger(paidAmountRupees)
                  ? {
                      remainingBalanceRupees: Math.max(
                        0,
                        premiumRupees - paidAmountRupees,
                      ),
                    }
                  : {}),
              }
            : null;
        return {
          ...policy,
          billing,
          applicationId: application.id,
          product: "box_office",
          projectName: application.film.title,
          policyNumber:
            policy.policyNumber ??
            policy.number ??
            policy.id ??
            "Policy number not provided",
        };
      }),
    ...quotes
      .filter((quote) => policyIsIssued(quote.policy, quote.status))
      .map((quote) => ({
        ...quote.policy,
        quoteId: quote.id,
        product: "production",
        projectName: quote.inputs.productionTitle,
        policyNumber:
          quote.policy.policyNumber ??
          quote.policy.number ??
          quote.policy.id ??
          "Policy number not provided",
      })),
  ];
}

function customerDashboard(user) {
  const applications = store.boxOfficeApplications.filter(
    (application) => application.ownerId === user.id,
  );
  const quotes = store.quotes.filter((quote) => quote.ownerId === user.id);
  const policies = getCustomerPolicies(applications, quotes);
  const claims = applications.flatMap((application) =>
    (application.claims ?? []).map((claim) => {
      const { submittedBy, statusHistory = [], ...customerClaim } = claim;
      return {
        ...customerClaim,
        statusHistory: statusHistory.map(({ actorId, ...event }) => event),
        applicationId: application.id,
        projectName: application.film.title,
        policyNumber:
          application.policy?.policyNumber ??
          application.policy?.number ??
          application.policy?.id ??
          "Policy number not provided",
      };
    }),
  );
  const billing = [];
  for (const application of applications) {
    const records = [
      application.policy?.billing,
      ...(Array.isArray(application.policy?.billingHistory)
        ? application.policy.billingHistory
        : []),
      application.payment?.status !== "not_configured"
        ? application.payment
        : null,
    ];
    for (const payment of records.filter(Boolean)) {
      billing.push({
        ...payment,
        applicationId: application.id,
        product: "box_office",
        projectName: application.film.title,
      });
    }
  }
  for (const quote of quotes) {
    const records = [
      quote.policy?.billing,
      ...(Array.isArray(quote.policy?.billingHistory)
        ? quote.policy.billingHistory
        : []),
    ];
    for (const payment of records.filter(Boolean)) {
      billing.push({
        ...payment,
        quoteId: quote.id,
        product: "production",
        projectName: quote.inputs.productionTitle,
      });
    }
  }
  const activity = [];
  const eventLabels = {
    application_submitted: "Box Office application submitted",
    document_reference_submitted: "Application document reference submitted",
    customer_underwriting_response_submitted: "Response sent to reviewer",
    underwriting_status_changed: "Application review status updated",
    document_review_updated: "Application document reviewed",
    release_date_change_requested: "Release-date change requested",
    release_date_change_reviewed: "Release-date change reviewed",
    box_office_revenue_reviewed: "Revenue entry reviewed",
    illustrative_calculation_draft_created: "Illustrative calculation draft created",
    reviewer_application_decision: "Reviewer decision recorded",
    application_withdrawn: "Application withdrawn",
    claim_submitted: "Claim submitted",
    claim_status_changed: "Claim status updated",
    policy_issued: "Policy issued",
    payment_status_updated: "Payment status updated",
  };
  for (const application of applications) {
    for (const event of application.auditEvents ?? []) {
      const description =
        event.type === "underwriting_status_changed" &&
        event.details?.status === "additional_information_required"
          ? "Additional information requested for application"
          : eventLabels[event.type];
      if (!description) continue;
      activity.push({
        id: event.id,
        description,
        occurredAt: event.occurredAt,
        applicationId: application.id,
        projectName: application.film.title,
      });
    }
    for (const claim of application.claims ?? []) {
      for (const event of claim.statusHistory ?? []) {
        activity.push({
          id: event.id ?? `${claim.id}-${event.occurredAt}`,
          description: `Claim status updated: ${String(event.status ?? claim.status).replaceAll("_", " ")}`,
          occurredAt: event.occurredAt,
          applicationId: application.id,
          projectName: application.film.title,
        });
      }
    }
    if (
      policyIsIssued(application.policy, application.status) &&
      application.policy.issuedAt
    ) {
      activity.push({
        id: `${application.policy.id ?? application.id}-issued`,
        description: "Policy issued",
        occurredAt: application.policy.issuedAt,
        applicationId: application.id,
        projectName: application.film.title,
      });
    }
  }
  for (const quote of quotes) {
    activity.push({
      id: `${quote.id}-submitted`,
      description: "Production quote request submitted",
      occurredAt: quote.createdAt,
      quoteId: quote.id,
      projectName: quote.inputs.productionTitle,
    });
    if (policyIsIssued(quote.policy, quote.status) && quote.policy.issuedAt) {
      activity.push({
        id: `${quote.policy.id ?? quote.id}-issued`,
        description: "Policy issued",
        occurredAt: quote.policy.issuedAt,
        quoteId: quote.id,
        projectName: quote.inputs.productionTitle,
      });
    }
  }
  for (const payment of billing) {
    if (!payment.updatedAt && !payment.settledAt) continue;
    activity.push({
      id: `${payment.invoiceNumber ?? payment.applicationId ?? payment.quoteId}-payment-${payment.updatedAt ?? payment.settledAt}`,
      description: `Payment status updated: ${String(payment.status).replaceAll("_", " ")}`,
      occurredAt: payment.updatedAt ?? payment.settledAt,
      applicationId: payment.applicationId,
      quoteId: payment.quoteId,
      projectName: payment.projectName,
    });
  }
  const notifications = activity.filter(({ description }) =>
    /submitted|requested|issued|payment status|claim status|reviewer decision/i.test(description),
  );
  const openClaimStatuses = new Set([
    "submitted",
    "under_review",
    "more_information_required",
    "human_decision_pending",
  ]);
  const pendingPaymentStatuses = new Set(["pending", "due", "overdue"]);
  const inProgressApplicationStatuses = new Set([
    "submitted",
    "document_review",
    "additional_information_required",
    "customer_response_received",
    "underwriting_review",
    "offer_prepared",
    "awaiting_customer_acceptance",
    "awaiting_payment",
  ]);
  return {
    user: {
      ...safeUser(user),
      displayName:
        applications.at(-1)?.applicant?.name ??
        quotes.at(-1)?.inputs?.applicantName ??
        user.email,
    },
    summary: {
      activePolicies: policies.filter((policy) => policy.status === "active").length,
      issuedPolicies: policies.filter((policy) => policy.status === "issued").length,
      applicationsInProgress: applications.filter((application) =>
        inProgressApplicationStatuses.has(application.status),
      ).length,
      openClaims: claims.filter((claim) => openClaimStatuses.has(claim.status)).length,
      pendingPayments: billing.filter((payment) =>
        pendingPaymentStatuses.has(payment.status),
      ).length,
    },
    applications: applications.map(publicBoxOfficeApplication),
    quotes: quotes.map(publicQuote),
    policies,
    claims,
    billing,
    documents: applications.flatMap((application) =>
      [
        ...(application.documents ?? [])
          .filter((document) => document.evidenceReference)
          .map((document) => ({
            applicationId: application.id,
            projectName: application.film.title,
            documentId: document.id,
            label: document.label,
            status: document.status,
            evidenceReference: document.evidenceReference,
            reviewerNote: document.reviewerNote,
            kind: "reference_only",
          })),
        ...(application.claims ?? []).flatMap((claim) =>
          (claim.evidenceReferences ?? []).map((evidenceReference, index) => ({
            applicationId: application.id,
            projectName: application.film.title,
            documentId: `${claim.id}-evidence-${index + 1}`,
            label: `Claim ${claim.id} evidence reference`,
            status: claim.status,
            evidenceReference,
            kind: "reference_only",
          })),
        ),
      ],
    ),
    activity: activity
      .sort((left, right) => new Date(right.occurredAt) - new Date(left.occurredAt))
      .slice(0, 20),
    notifications: notifications
      .sort((left, right) => new Date(right.occurredAt) - new Date(left.occurredAt))
      .slice(0, 20),
  };
}

function reviewedRevenueInputs(application) {
  return application.revenueStreams.map((stream) => ({
    ...stream,
    receiptId: stream.id,
    producerShareAmount:
      stream.acceptanceStatus === "accepted"
        ? stream.reviewerAcceptedNetRevenueRupees
        : stream.producerShareAmount,
    deductionsAmount:
      stream.acceptanceStatus === "accepted" ? 0 : stream.deductionsAmount,
    accepted: stream.acceptanceStatus === "accepted",
    verified:
      stream.acceptanceStatus === "accepted" &&
      stream.verificationStatus === "verified",
  }));
}

function calculateApplicationRevenue(application, configuration) {
  const revenue = calculateVerifiedEligibleRevenue({
    revenueStreams: reviewedRevenueInputs(application),
    configuration,
  });
  const applicableContractedEntries = application.revenueStreams.filter(
    (stream) =>
      stream.classification === "contracted" &&
      configuration.eligibleRevenueCategories.includes(stream.category) &&
      stream.currency === configuration.currency,
  );
  const revenueVerified =
    applicableContractedEntries.length > 0 &&
    applicableContractedEntries.every(
      (stream) =>
        stream.acceptanceStatus === "accepted" &&
        stream.verificationStatus === "verified" &&
        typeof stream.evidenceReference === "string" &&
        stream.evidenceReference.trim(),
    );
  return { ...revenue, revenueVerified };
}

function updateVerifiedRevenueAggregate(application) {
  const calculation = calculateApplicationRevenue(
    application,
    boxOfficeConfig.calculation,
  );
  application.verifiedEligibleRevenueRupees =
    calculation.includedReceipts.length > 0
      ? calculation.verifiedEligibleRevenueRupees
      : null;
}

function boxOfficeApplicationReference() {
  return `BO-${new Date().getUTCFullYear()}-${randomBytes(5).toString("hex").toUpperCase()}`;
}

async function createBoxOfficeApplication(request, response, user) {
  const body = await readJson(request);
  const validation = validateBoxOfficeApplication(body);
  if (validation.errors.length > 0) {
    sendJson(response, 422, {
      error: "Review the Box Office application details.",
      validationErrors: validation.errors,
    });
    return;
  }
  const values = validation.value;
  if (
    store.boxOfficeApplications.some(
      (application) =>
        application.ownerId === user.id &&
        application.submissionId === values.submissionId,
    )
  ) {
    sendJson(response, 409, {
      error: "This Box Office application has already been received.",
    });
    return;
  }
  const conflicts = findReleaseConflicts(store.boxOfficeApplications, values);
  const submittedAt = new Date().toISOString();
  const acceptedIds = body.acknowledgements;
  const application = {
    id: boxOfficeApplicationReference(),
    ownerId: user.id,
    submissionId: values.submissionId,
    product: "box_office",
    status: "submitted",
    createdAt: submittedAt,
    updatedAt: submittedAt,
    applicant: values.applicant,
    film: values.film,
    release: values.release,
    collectionHistory: values.collectionHistory,
    revenueStreams: values.revenueStreams.map((stream) => ({
      ...stream,
      id: randomUUID(),
      reviewerAcceptedNetRevenueRupees: null,
      verifiedNetProducerRevenueRupees: null,
      reviewHistory: [],
    })),
    selfDeclaredContractedNetRevenueRupees:
      values.selfDeclaredContractedNetRevenueRupees,
    verifiedEligibleRevenueRupees: null,
    calculationDrafts: [],
    reviewDecisions: [],
    reviewFlags: assessApplicationReviewFlags(values, conflicts.length),
    releaseConflicts: conflicts.map(({ date, territory }) => ({ date, territory })),
    deadlines: values.deadlines,
    documents: createApplicationDocumentChecklist(values.documentReferences),
    underwriting: {
      status: "human_review_required",
      reviewerNotes: [],
      proposedTerms: null,
    },
    payment: {
      status: "not_configured",
      provider: null,
      paidAmountRupees: 0,
      settledAt: null,
    },
    policy: null,
    claims: [],
    consent: {
      product: "box_office",
      termsVersion: boxOfficePublicConfig.termsVersion,
      configurationVersion: boxOfficePublicConfig.version,
      acknowledgements: acceptedIds.map((id) => ({ id, acceptedAt: submittedAt })),
      acceptedAt: submittedAt,
    },
    auditEvents: [],
  };
  application.auditEvents = appendAuditEvent(
    application,
    "application_submitted",
    user.id,
    {
      status: application.status,
      termsVersion: application.consent.termsVersion,
      configurationVersion: application.consent.configurationVersion,
    },
  );
  store.boxOfficeApplications.push(application);
  try {
    await persistStore();
  } catch (error) {
    store.boxOfficeApplications = store.boxOfficeApplications.filter(
      (candidate) => candidate.id !== application.id,
    );
    throw error;
  }
  sendJson(response, 201, {
    application: publicBoxOfficeApplication(application),
  });
}

function requireUnderwriter(request, response) {
  const user = currentUser(request);
  if (!user) {
    sendJson(response, 401, { error: "Sign in to access underwriting tools." });
    return null;
  }
  if (!isUnderwriter(user)) {
    sendJson(response, 403, { error: "Underwriting access is restricted." });
    return null;
  }
  return user;
}

function updateBoxOfficeStatus(application, status, reviewer, notes) {
  if (!isValidStatus(status)) {
    throw Object.assign(new Error("Select a valid Box Office review status."), {
      status: 422,
    });
  }
  if (status === "policy_issued" || status === "approved_for_issuance") {
    if (
      !canIssuePolicy({
        status,
        paymentStatus: application.payment.status,
        approvedTerms: application.underwriting.proposedTerms,
      })
    ) {
      throw Object.assign(
        new Error("Policy issuance is disabled until approved terms and verified payment-provider integration exist."),
        { status: 409 },
      );
    }
  }
  const allowedReviewerStatuses = new Set([
    "document_review",
    "additional_information_required",
    "underwriting_review",
    "declined",
    "withdrawn",
  ]);
  if (!allowedReviewerStatuses.has(status)) {
    throw Object.assign(new Error("This status transition is not available in the prototype."), {
      status: 422,
    });
  }
  if (typeof notes !== "string" || notes.trim().length < 5 || notes.length > 1000) {
    throw Object.assign(
      new Error("Provide a reviewer rationale between 5 and 1000 characters for this status decision."),
      { status: 422 },
    );
  }
  const transitions = {
    submitted: new Set([
      "document_review",
      "additional_information_required",
      "underwriting_review",
      "declined",
      "withdrawn",
    ]),
    document_review: new Set([
      "document_review",
      "additional_information_required",
      "underwriting_review",
      "declined",
      "withdrawn",
    ]),
    additional_information_required: new Set([
      "document_review",
      "additional_information_required",
      "underwriting_review",
      "declined",
      "withdrawn",
    ]),
    customer_response_received: new Set([
      "document_review",
      "additional_information_required",
      "underwriting_review",
      "declined",
      "withdrawn",
    ]),
    underwriting_review: new Set([
      "document_review",
      "additional_information_required",
      "underwriting_review",
      "declined",
      "withdrawn",
    ]),
  };
  if (!transitions[application.status]?.has(status)) {
    throw Object.assign(new Error("This review status transition is not permitted."), {
      status: 409,
    });
  }
  application.status = status;
  application.underwriting.status = status;
  application.updatedAt = new Date().toISOString();
  application.reviewDecisions ??= [];
  application.reviewDecisions.push({
    decision: status,
    reason: notes.trim(),
    reviewerId: reviewer.id,
    occurredAt: application.updatedAt,
  });
  application.auditEvents = appendAuditEvent(
    application,
    "underwriting_status_changed",
    reviewer.id,
    { status, notes: typeof notes === "string" ? notes.slice(0, 1000) : "" },
  );
}

function recordApplicationReviewDecision(application, reviewer, decision, reason) {
  const validDecisions = new Set(["approved", "rejected", "needs_clarification"]);
  if (!validDecisions.has(decision)) {
    throw Object.assign(new Error("Select approve, reject or request clarification."), {
      status: 422,
    });
  }
  if (
    typeof reason !== "string" ||
    reason.trim().length < 5 ||
    reason.length > 1000
  ) {
    throw Object.assign(
      new Error("Provide a reviewer reason between 5 and 1000 characters."),
      { status: 422 },
    );
  }
  if (
    application.policy ||
    ["withdrawn", "declined"].includes(application.status)
  ) {
    throw Object.assign(
      new Error("This application is closed or already has a policy record."),
      { status: 409 },
    );
  }

  const occurredAt = new Date().toISOString();
  const record = {
    decision,
    reason: reason.trim(),
    reviewerId: reviewer.id,
    occurredAt,
  };
  application.reviewOutcome = record;
  application.reviewDecisions ??= [];
  application.reviewDecisions.push(record);
  application.underwriting ??= { status: application.status };
  application.underwriting.reviewerNotes ??= [];
  application.underwriting.reviewerNotes.push({
    reviewerId: reviewer.id,
    note: record.reason,
    createdAt: occurredAt,
  });
  if (decision === "rejected") {
    application.status = "declined";
    application.underwriting.status = "declined";
  } else if (decision === "needs_clarification") {
    application.status = "additional_information_required";
    application.underwriting.status = "additional_information_required";
  } else if (decision === "approved") {
    application.status = "approved_for_issuance";
    application.underwriting.status = "approved_for_issuance";
  }
  application.updatedAt = occurredAt;
  application.auditEvents = appendAuditEvent(
    application,
    "reviewer_application_decision",
    reviewer.id,
    { decision, reason: record.reason },
  );
  return record;
}

async function routeRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
  const path = url.pathname;
  if (
    await handleTmdbRequest(request, response, {
      sendJson,
      authorize: (tmdbRequest, tmdbResponse) =>
        Boolean(requireUnderwriter(tmdbRequest, tmdbResponse)),
      service: tmdbService,
    })
  ) {
    return;
  }
  if (
    await handleRiskAnalysisRequest(request, response, {
      sendJson,
      readJson,
      authorizeAnalysis: (analysisRequest, analysisResponse) =>
        Boolean(requireUnderwriter(analysisRequest, analysisResponse)),
      tmdbService,
      financialDataService: movieFinancialDataService,
      loadApplication: (applicationId) =>
        store.boxOfficeApplications.find((candidate) => candidate.id === applicationId) ?? null,
      saveAssessment: async (application, assessment, analysisRequest) => {
        const reviewer = currentUser(analysisRequest);
        if (!reviewer || !isUnderwriter(reviewer)) {
          throw new Error("Reviewer session is no longer available.");
        }
        const savedAssessment = {
          id: randomUUID(),
          applicationId: application.id,
          assessmentStatus: assessment.assessmentStatus,
          riskScore: assessment.riskScore,
          riskCategory: assessment.riskCategory,
          assessmentTimestamp: assessment.assessmentTimestamp,
          confidenceScore: assessment.dataQuality?.confidenceScore ?? null,
          reviewerId: reviewer.id,
        };
        const previousAuditEvents = application.auditEvents;
        const previousUpdatedAt = application.updatedAt;
        const hadRiskAssessments = Array.isArray(application.riskAssessments);
        application.riskAssessments ??= [];
        application.riskAssessments.push(savedAssessment);
        application.auditEvents = appendAuditEvent(
          application,
          "commercial_risk_assessment_saved",
          reviewer.id,
          {
            riskAssessmentId: savedAssessment.id,
            assessmentStatus: savedAssessment.assessmentStatus,
            riskScore: savedAssessment.riskScore,
            riskCategory: savedAssessment.riskCategory,
            assessmentTimestamp: savedAssessment.assessmentTimestamp,
          },
        );
        application.updatedAt = new Date().toISOString();
        try {
          await persistStore();
        } catch (error) {
          const assessmentIndex = application.riskAssessments.findIndex(
            ({ id }) => id === savedAssessment.id,
          );
          if (assessmentIndex >= 0) {
            application.riskAssessments.splice(assessmentIndex, 1);
          }
          if (!hadRiskAssessments && application.riskAssessments.length === 0) {
            delete application.riskAssessments;
          }
          if (previousAuditEvents === undefined) {
            delete application.auditEvents;
          } else {
            application.auditEvents = previousAuditEvents;
          }
          if (previousUpdatedAt === undefined) {
            delete application.updatedAt;
          } else {
            application.updatedAt = previousUpdatedAt;
          }
          throw error;
        }
        return savedAssessment;
      },
    })
  ) {
    return;
  }
  if (
    await handleHistoricalFilmRequest(request, response, {
      sendJson,
      readJson,
      authorizeCreate: (filmRequest, filmResponse) =>
        Boolean(requireUnderwriter(filmRequest, filmResponse)),
    })
  ) {
    return;
  }
  if (request.method === "GET" && path === "/api/health") {
    sendJson(response, 200, { status: "ok" });
    return;
  }
  if (request.method === "GET" && path === "/api/production/config") {
    sendJson(response, 200, publicProductionConfig());
    return;
  }
  if (request.method === "GET" && path === "/api/box-office/config") {
    sendJson(response, 200, boxOfficePublicConfig);
    return;
  }
  if (request.method === "POST" && path === "/api/auth/register") {
    await register(request, response);
    return;
  }
  if (request.method === "POST" && path === "/api/auth/reviewer-register") {
    await registerReviewer(request, response);
    return;
  }
  if (request.method === "POST" && path === "/api/auth/login") {
    await login(request, response);
    return;
  }
  if (request.method === "POST" && path === "/api/auth/reviewer-login") {
    await login(request, response, { reviewerOnly: true });
    return;
  }
  if (request.method === "POST" && path === "/api/auth/logout") {
    clearSession(request, response);
    sendJson(response, 200, { status: "signed_out" });
    return;
  }
  if (request.method === "GET" && path === "/api/auth/me") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to continue." });
      return;
    }
    sendJson(response, 200, { user: safeUser(user) });
    return;
  }
  if (request.method === "GET" && path === "/api/customer/dashboard") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to view your customer dashboard." });
      return;
    }
    sendJson(response, 200, customerDashboard(user));
    return;
  }
  if (request.method === "POST" && path === "/api/quotes/estimate") {
    await estimateQuote(request, response);
    return;
  }
  if (path === "/api/box-office/applications" && request.method === "POST") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in before submitting a Box Office application." });
      return;
    }
    await createBoxOfficeApplication(request, response, user);
    return;
  }
  if (path === "/api/box-office/applications" && request.method === "GET") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to view your Box Office applications." });
      return;
    }
    const applications = store.boxOfficeApplications
      .filter((application) => application.ownerId === user.id)
      .map(publicBoxOfficeApplication);
    sendJson(response, 200, { applications });
    return;
  }
  const documentSubmissionMatch = path.match(
    /^\/api\/box-office\/applications\/([^/]+)\/documents$/,
  );
  if (documentSubmissionMatch && request.method === "POST") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to submit a document reference." });
      return;
    }
    const id = decodeURIComponent(documentSubmissionMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === id && candidate.ownerId === user.id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Document reference must be a JSON object." });
      return;
    }
    const document = application.documents.find(({ id: documentId }) => documentId === body.documentId);
    if (!document) {
      sendJson(response, 422, { error: "Select a valid document checklist item." });
      return;
    }
    if (!["not_submitted", "more_information_required", "rejected"].includes(document.status)) {
      sendJson(response, 409, { error: "This document cannot be resubmitted in its current state." });
      return;
    }
    if (
      typeof body.evidenceReference !== "string" ||
      body.evidenceReference.trim().length < 2 ||
      body.evidenceReference.length > 240
    ) {
      sendJson(response, 422, { error: "Provide a document reference between 2 and 240 characters." });
      return;
    }
    document.evidenceReference = body.evidenceReference.trim();
    document.status = "submitted";
    document.reviewedAt = null;
    document.reviewerNote = null;
    application.updatedAt = new Date().toISOString();
    application.auditEvents = appendAuditEvent(
      application,
      "document_reference_submitted",
      user.id,
      { documentId: document.id, evidenceReference: document.evidenceReference },
    );
    await persistStore();
    sendJson(response, 201, {
      application: publicBoxOfficeApplication(application),
    });
    return;
  }
  const responseSubmissionMatch = path.match(
    /^\/api\/box-office\/applications\/([^/]+)\/responses$/,
  );
  if (responseSubmissionMatch && request.method === "POST") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to respond to underwriting." });
      return;
    }
    if (isUnderwriter(user)) {
      sendJson(response, 403, { error: "Only the application-owning customer may respond to underwriting." });
      return;
    }
    const id = decodeURIComponent(responseSubmissionMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === id && candidate.ownerId === user.id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    if (!hasOutstandingBoxOfficeClarification(application)) {
      sendJson(response, 409, { error: "A reviewer response is not currently requested." });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Underwriting response must be a JSON object." });
      return;
    }
    if (
      typeof body.message !== "string" ||
      body.message.trim().length < 5 ||
      body.message.length > 2000
    ) {
      sendJson(response, 422, { error: "Provide a response between 5 and 2000 characters." });
      return;
    }
    const evidenceReferences = body.evidenceReferences ?? [];
    if (
      !Array.isArray(evidenceReferences) ||
      evidenceReferences.length > 10 ||
      evidenceReferences.some(
        (reference) =>
          typeof reference !== "string" ||
          reference.trim().length < 2 ||
          reference.trim().length > 240,
      ) ||
      new Set(evidenceReferences.map((reference) => reference.trim().toLowerCase())).size !==
        evidenceReferences.length
    ) {
      sendJson(response, 422, {
        error: "Provide up to 10 unique evidence references, each between 2 and 240 characters.",
      });
      return;
    }
    if (!hasOutstandingBoxOfficeClarification(application)) {
      sendJson(response, 409, { error: "A reviewer response has already been submitted for this clarification." });
      return;
    }
    const responseRecord = {
      message: body.message.trim(),
      evidenceReferences: evidenceReferences.map((reference) => reference.trim()),
      submittedAt: new Date().toISOString(),
      submittedBy: user.id,
    };
    application.customerResponses ??= [];
    application.customerResponses.push(responseRecord);
    application.status = "customer_response_received";
    application.underwriting.status = application.status;
    application.updatedAt = responseRecord.submittedAt;
    application.auditEvents = appendAuditEvent(
      application,
      "customer_underwriting_response_submitted",
      user.id,
      {
        submittedAt: responseRecord.submittedAt,
        message: responseRecord.message,
        evidenceReferences: responseRecord.evidenceReferences,
      },
    );
    await persistStore();
    sendJson(response, 201, {
      application: publicBoxOfficeApplication(application),
    });
    return;
  }
  const releaseChangeMatch = path.match(
    /^\/api\/box-office\/applications\/([^/]+)\/release-date-changes$/,
  );
  if (releaseChangeMatch && request.method === "POST") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to request a release-date change." });
      return;
    }
    const applicationId = decodeURIComponent(releaseChangeMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === applicationId && candidate.ownerId === user.id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    if (application.policy) {
      sendJson(response, 409, {
        error: "Release-date changes require a separate policy endorsement after issuance.",
      });
      return;
    }
    if (["withdrawn", "declined"].includes(application.status)) {
      sendJson(response, 409, { error: "Release changes cannot be requested for a closed application." });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Release-date change must be a JSON object." });
      return;
    }
    const change = classifyReleaseDateChange(
      application.release.theatricalDate,
      body?.proposedDate,
    );
    if (!change) {
      sendJson(response, 422, {
        error: "Enter a valid release date different from the current date.",
      });
      return;
    }
    if (typeof body.reason !== "string" || body.reason.trim().length < 5 || body.reason.length > 1000) {
      sendJson(response, 422, {
        error: "Explain the requested release-date change in 5 to 1000 characters.",
      });
      return;
    }
    change.reason = body.reason.trim();
    change.requestedAt = new Date().toISOString();
    change.status = "pending_human_review";
    application.releaseDateChangeRequests ??= [];
    application.releaseDateChangeRequests.push(change);
    application.updatedAt = change.requestedAt;
    application.auditEvents = appendAuditEvent(
      application,
      "release_date_change_requested",
      user.id,
      change,
    );
    await persistStore();
    sendJson(response, 201, {
      application: publicBoxOfficeApplication(application),
      change,
    });
    return;
  }
  const boxOfficeApplicationMatch = path.match(
    /^\/api\/box-office\/applications\/([^/]+)$/,
  );
  const withdrawalMatch = path.match(
    /^\/api\/box-office\/applications\/([^/]+)\/withdraw$/,
  );
  if (withdrawalMatch && request.method === "POST") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to withdraw this application." });
      return;
    }
    const id = decodeURIComponent(withdrawalMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === id && candidate.ownerId === user.id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    if (application.policy || ["declined", "withdrawn"].includes(application.status)) {
      sendJson(response, 409, { error: "This application cannot be withdrawn in its current state." });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Withdrawal request must be a JSON object." });
      return;
    }
    if (typeof body.reason !== "string" || body.reason.trim().length < 5 || body.reason.length > 1000) {
      sendJson(response, 422, { error: "Provide a withdrawal reason between 5 and 1000 characters." });
      return;
    }
    application.status = "withdrawn";
    application.underwriting.status = "withdrawn";
    application.updatedAt = new Date().toISOString();
    application.auditEvents = appendAuditEvent(
      application,
      "application_withdrawn",
      user.id,
      { reason: body.reason.trim().slice(0, 1000) },
    );
    await persistStore();
    sendJson(response, 200, {
      application: publicBoxOfficeApplication(application),
    });
    return;
  }
  const claimsMatch = path.match(
    /^\/api\/box-office\/applications\/([^/]+)\/claims$/,
  );
  if (claimsMatch && request.method === "POST") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to access this application." });
      return;
    }
    const id = decodeURIComponent(claimsMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === id && candidate.ownerId === user.id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    if (!policyIsIssued(application.policy, application.status)) {
      sendJson(response, 409, {
        error: "A claim can only be submitted against an issued Box Office policy.",
      });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Claim details must be a JSON object." });
      return;
    }
    if (parseCalendarDate(body.incidentDate) === null) {
      sendJson(response, 422, { error: "Enter a valid incident date." });
      return;
    }
    if (
      typeof body.description !== "string" ||
      body.description.trim().length < 10 ||
      body.description.length > 3000
    ) {
      sendJson(response, 422, { error: "Describe the incident in 10 to 3000 characters." });
      return;
    }
    if (
      body.claimedAmountRupees !== undefined &&
      body.claimedAmountRupees !== null &&
      (!Number.isSafeInteger(body.claimedAmountRupees) ||
        body.claimedAmountRupees <= 0)
    ) {
      sendJson(response, 422, { error: "Claimed amount must be a positive whole-rupee amount." });
      return;
    }
    const evidenceReferences = body.evidenceReferences ?? [];
    if (
      !Array.isArray(evidenceReferences) ||
      evidenceReferences.length > 10 ||
      evidenceReferences.some(
        (reference) =>
          typeof reference !== "string" ||
          reference.trim().length < 2 ||
          reference.trim().length > 240,
      ) ||
      new Set(evidenceReferences.map((reference) => reference.trim().toLowerCase())).size !==
        evidenceReferences.length
    ) {
      sendJson(response, 422, {
        error: "Provide at most 10 unique evidence references, each between 2 and 240 characters.",
      });
      return;
    }
    const submittedAt = new Date().toISOString();
    const claim = {
      id: `CL-${new Date().getUTCFullYear()}-${randomBytes(5).toString("hex").toUpperCase()}`,
      policyId:
        application.policy.policyNumber ??
        application.policy.number ??
        application.policy.id,
      incidentDate: body.incidentDate,
      description: body.description.trim(),
      claimedAmountRupees: body.claimedAmountRupees ?? null,
      evidenceReferences: evidenceReferences.map((reference) => reference.trim()),
      status: "submitted",
      submittedAt,
      submittedBy: user.id,
      decision: null,
      statusHistory: [{
        status: "submitted",
        occurredAt: submittedAt,
        actorId: user.id,
        reason: "Claim submitted for authorized human review.",
      }],
    };
    application.claims ??= [];
    application.claims.push(claim);
    application.auditEvents = appendAuditEvent(
      application,
      "claim_submitted",
      user.id,
      { claimId: claim.id, submittedAt },
    );
    application.updatedAt = submittedAt;
    await persistStore();
    sendJson(response, 201, {
      claim,
      applicationId: application.id,
      status: "submitted",
      disclaimer: "Submission is not claim approval, coverage confirmation, or a payment decision.",
    });
    return;
  }
  if (boxOfficeApplicationMatch && request.method === "GET") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to view this Box Office application." });
      return;
    }
    const id = decodeURIComponent(boxOfficeApplicationMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === id && candidate.ownerId === user.id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    sendJson(response, 200, {
      application: publicBoxOfficeApplication(application),
    });
    return;
  }
  if (path === "/api/underwriting/box-office/applications" && request.method === "GET") {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    sendJson(response, 200, {
      applications: store.boxOfficeApplications.map(publicBoxOfficeApplication),
    });
    return;
  }
  if (
    path === "/api/reviewer/box-office/applications" &&
    request.method === "GET"
  ) {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    const awaitingReview = store.boxOfficeApplications.filter(
      (application) =>
        !application.policy &&
        !["withdrawn", "declined"].includes(application.status) &&
        !["approved", "rejected"].includes(application.reviewOutcome?.decision) &&
        application.status !== "additional_information_required",
    );
    sendJson(response, 200, {
      applications: awaitingReview.map(publicBoxOfficeApplication),
    });
    return;
  }
  const reviewerApplicationMatch = path.match(
    /^\/api\/reviewer\/box-office\/applications\/([^/]+)$/,
  );
  if (reviewerApplicationMatch && request.method === "GET") {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    const id = decodeURIComponent(reviewerApplicationMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    sendJson(response, 200, {
      application: publicBoxOfficeApplication(application),
    });
    return;
  }
  const reviewerDecisionMatch = path.match(
    /^\/api\/reviewer\/box-office\/applications\/([^/]+)\/decision$/,
  );
  if (reviewerDecisionMatch && request.method === "POST") {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    const id = decodeURIComponent(reviewerDecisionMatch[1]);
    const application = store.boxOfficeApplications.find(
      (candidate) => candidate.id === id,
    );
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Application decision must be a JSON object." });
      return;
    }
    if (
      Object.keys(body).some(
        (key) => !["decision", "reason"].includes(key),
      )
    ) {
      sendJson(response, 422, {
        error: "Only a decision and reviewer reason may be submitted. Financial values are calculated from the saved application.",
      });
      return;
    }
    if (application.policy) {
      sendJson(response, 409, { error: "This application already has an issued policy record." });
      return;
    }
    if (body.decision === "approved") {
      const savedRiskAssessment = application.riskAssessments?.at(-1);
      if (!savedRiskAssessment || savedRiskAssessment.applicationId !== application.id) {
        sendJson(response, 409, {
          error: "A valid saved risk assessment is required before approving and issuing a policy record.",
        });
        return;
      }
      const currentBudget = currentApplicationBudget(application);
      let expectedCalculation;
      try {
        expectedCalculation = calculateRiskBasedPremium({
          approvedProductionBudgetRupees: currentBudget,
          riskAssessment: savedRiskAssessment,
        });
      } catch (error) {
        sendJson(response, error.status ?? 422, { error: error.message });
        return;
      }
      const latestCalculation =
        application.riskBasedPremiumCalculations?.at(-1);
      if (
        !latestCalculation ||
        latestCalculation.riskAssessment?.id !== savedRiskAssessment.id ||
        latestCalculation.approvedProductionBudgetRupees !== currentBudget ||
        latestCalculation.configurationVersion !==
          expectedCalculation.configurationVersion ||
        latestCalculation.totalPremiumRupees !==
          expectedCalculation.totalPremiumRupees
      ) {
        sendJson(response, 409, {
          error: "Calculate and review the current premium breakdown before approving and issuing the policy record.",
        });
        return;
      }
    }
    const previousApplication = structuredClone(application);
    let decision;
    try {
      decision = recordApplicationReviewDecision(
        application,
        reviewer,
        body.decision,
        body.reason,
      );
      if (body.decision === "approved") {
        const issuedAt = decision.occurredAt;
        application.approvedProductionBudgetRupees =
          currentApplicationBudget(previousApplication);
        application.policy = createPolicySnapshot(
          application,
          application.riskBasedPremiumCalculations.at(-1),
          reviewer,
          issuedAt,
        );
        application.status = "policy_issued";
        application.underwriting.status = "policy_issued";
        application.auditEvents = appendAuditEvent(
          application,
          "policy_issued",
          reviewer.id,
          {
            policyNumber: application.policy.policyNumber,
            financialSnapshot: application.policy.financialSnapshot,
            reviewerDecisionAt: decision.occurredAt,
          },
          new Date(issuedAt),
        );
      }
      await persistStore();
    } catch (error) {
      Object.assign(application, previousApplication);
      if (!Number.isInteger(error.status)) {
        console.error("Reviewer application decision could not be saved.", error);
      }
      sendJson(response, error.status ?? 500, {
        error: Number.isInteger(error.status)
          ? error.message
          : "Reviewer decision could not be saved. Try again.",
      });
      return;
    }
    sendJson(response, 200, {
      application: publicBoxOfficeApplication(application),
      decision,
      policyIssued: Boolean(application.policy),
      paymentProcessed: false,
      disclaimer: application.policy
        ? "A prototype policy record was issued; it is not active and does not provide real insurance coverage."
        : "Academic reviewer decision only; no policy or payment is created.",
    });
    return;
  }
  if (
    path === "/api/underwriting/box-office/calculation-configurations" &&
    request.method === "GET"
  ) {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    sendJson(response, 200, {
      configurations: store.boxOfficeCalculationConfigurations.map(
        ({ version, configuration }) => configuration,
      ),
    });
    return;
  }
  const underwritingMatch = path.match(
    /^\/api\/underwriting\/box-office\/applications\/([^/]+)$/,
  );
  if (underwritingMatch && request.method === "PATCH") {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    const id = decodeURIComponent(underwritingMatch[1]);
    const application = store.boxOfficeApplications.find((candidate) => candidate.id === id);
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    if (application.policy) {
      sendJson(response, 409, {
        error: "This application has an issued policy snapshot; underwriting changes are closed.",
      });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Underwriting review must be a JSON object." });
      return;
    }
    try {
      if (body.revenueEntryId !== undefined) {
        const entry = reviewBoxOfficeRevenueEntry(
          application,
          body.revenueEntryId,
          body.decision,
          {
            note: body.reviewerNote,
            acceptedNetRevenueRupees: body.acceptedNetRevenueRupees,
            reviewerId: reviewer.id,
          },
        );
        updateVerifiedRevenueAggregate(application);
        application.auditEvents = appendAuditEvent(
          application,
          "box_office_revenue_reviewed",
          reviewer.id,
          {
            revenueEntryId: entry.id,
            decision: body.decision,
            acceptedNetRevenueRupees: entry.reviewerAcceptedNetRevenueRupees,
            verificationStatus: entry.verificationStatus,
            reason: body.reviewerNote.trim(),
          },
        );
      } else if (body.documentId !== undefined) {
        if (typeof body.reviewerNote !== "string" || body.reviewerNote.trim().length < 5) {
          sendJson(response, 422, { error: "A reviewer note is required for document decisions." });
          return;
        }
        application.documents = setDocumentReview(
          application.documents,
          body.documentId,
          body.documentStatus,
          body.reviewerNote,
          reviewer.id,
        );
        application.auditEvents = appendAuditEvent(
          application,
          "document_review_updated",
          reviewer.id,
          {
            documentId: body.documentId,
            status: body.documentStatus,
            note: body.reviewerNote.slice(0, 1000),
          },
        );
        application.reviewDecisions ??= [];
        application.reviewDecisions.push({
          decision: `document_${body.documentStatus}`,
          reason: body.reviewerNote.trim(),
          reviewerId: reviewer.id,
          occurredAt: application.documents.find(({ id: documentId }) => documentId === body.documentId).reviewedAt,
          documentId: body.documentId,
        });
      } else if (body.releaseChangeRequestId !== undefined) {
        const change = application.releaseDateChangeRequests?.find(
          (item) => item.requestedAt === body.releaseChangeRequestId,
        );
        if (!change || change.status !== "pending_human_review") {
          sendJson(response, 404, { error: "Pending release-date change request not found." });
          return;
        }
        if (!["accepted", "declined"].includes(body.decision)) {
          sendJson(response, 422, { error: "Reviewer decision must be accepted or declined." });
          return;
        }
        if (typeof body.reviewerNote !== "string" || body.reviewerNote.trim().length < 5) {
          sendJson(response, 422, { error: "A reviewer rationale of at least 5 characters is required." });
          return;
        }
        change.status = body.decision;
        change.reviewedAt = new Date().toISOString();
        change.reviewerId = reviewer.id;
        change.reviewerNote = body.reviewerNote.trim().slice(0, 1000);
        if (body.decision === "accepted") {
          application.release.theatricalDate = change.proposedDate;
          application.deadlines = getApplicationDeadlines(change.proposedDate);
          application.reviewFlags = assessApplicationReviewFlags(
            application,
            application.releaseConflicts.length,
          );
        }
        application.auditEvents = appendAuditEvent(
          application,
          "release_date_change_reviewed",
          reviewer.id,
          {
            proposedDate: change.proposedDate,
            decision: body.decision,
            reviewerNote: change.reviewerNote,
          },
        );
        application.reviewDecisions ??= [];
        application.reviewDecisions.push({
          decision: `release_date_change_${change.status}`,
          reason: change.reviewerNote,
          reviewerId: reviewer.id,
          occurredAt: change.reviewedAt,
          proposedDate: change.proposedDate,
        });
      } else {
        updateBoxOfficeStatus(application, body.status, reviewer, body.reviewerNote);
        if (typeof body.reviewerNote === "string" && body.reviewerNote.trim()) {
          application.underwriting.reviewerNotes.push({
            reviewerId: reviewer.id,
            note: body.reviewerNote.trim().slice(0, 1000),
            createdAt: application.updatedAt,
          });
        }
      }
      application.updatedAt = new Date().toISOString();
      await persistStore();
    } catch (error) {
      if (Number.isInteger(error.status)) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      throw error;
    }
    sendJson(response, 200, {
      application: publicBoxOfficeApplication(application),
    });
    return;
  }
  const indicativePremiumMatch = path.match(
    /^\/api\/underwriting\/box-office\/applications\/([^/]+)\/indicative-premium$/,
  );
  const riskBasedPremiumMatch = path.match(
    /^\/api\/underwriting\/box-office\/applications\/([^/]+)\/risk-premium$/,
  );
  const calculationDraftMatch = path.match(
    /^\/api\/underwriting\/box-office\/applications\/([^/]+)\/calculation-drafts$/,
  );
  if (calculationDraftMatch && request.method === "POST") {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    const id = decodeURIComponent(calculationDraftMatch[1]);
    const application = store.boxOfficeApplications.find((candidate) => candidate.id === id);
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Calculation draft inputs must be a JSON object." });
      return;
    }
    const allowedDraftFields = new Set([
      "configurationVersion",
      "currency",
      "benchmarkRupees",
      "benchmarkApproved",
      "benchmarkDecisionReason",
      "eligibleLossRupees",
      "reviewerNote",
    ]);
    if (Object.keys(body).some((key) => !allowedDraftFields.has(key))) {
      sendJson(response, 422, {
        error: "Calculation draft includes unsupported fields. Premium and risk inputs are configuration-derived.",
      });
      return;
    }
    const configurationRecord = store.boxOfficeCalculationConfigurations.find(
      ({ version }) => version === body.configurationVersion,
    );
    if (!configurationRecord) {
      sendJson(response, 422, { error: "Select a retained Box Office calculation configuration version." });
      return;
    }
    const configuration = configurationRecord.configuration;
    if (body.currency !== configuration.currency) {
      sendJson(response, 422, { error: "Calculation currency must match the selected configuration." });
      return;
    }
    if (
      typeof body.reviewerNote !== "string" ||
      body.reviewerNote.trim().length < 5 ||
      body.reviewerNote.length > 1000
    ) {
      sendJson(response, 422, { error: "Provide a calculation rationale between 5 and 1000 characters." });
      return;
    }
    if (
      body.benchmarkApproved !== undefined &&
      typeof body.benchmarkApproved !== "boolean"
    ) {
      sendJson(response, 422, { error: "Benchmark decision must be a boolean." });
      return;
    }
    if (
      body.benchmarkApproved === true &&
      configuration.approvals.benchmark !== true
    ) {
      sendJson(response, 409, { error: "This academic configuration does not authorize benchmark approval." });
      return;
    }
    if (
      body.benchmarkApproved === true &&
      (typeof body.benchmarkDecisionReason !== "string" ||
        body.benchmarkDecisionReason.trim().length < 5 ||
        body.benchmarkDecisionReason.length > 1000)
    ) {
      sendJson(response, 422, { error: "Explain the benchmark decision in 5 to 1000 characters." });
      return;
    }
    const eligibleLossInputRupees = body.eligibleLossRupees ?? null;
    if (
      eligibleLossInputRupees !== null &&
      (!Number.isSafeInteger(eligibleLossInputRupees) || eligibleLossInputRupees < 0)
    ) {
      sendJson(response, 422, { error: "Candidate eligible loss must be a non-negative whole-rupee amount." });
      return;
    }
    const savedRiskAssessment = application.riskAssessments?.at(-1);
    if (!savedRiskAssessment) {
      sendJson(response, 409, {
        error: "Run and save a risk assessment before creating a combined calculation draft.",
      });
      return;
    }
    if (savedRiskAssessment.applicationId !== application.id) {
      sendJson(response, 409, {
        error: "The saved risk assessment does not belong to this application. Run a new assessment.",
      });
      return;
    }
    try {
      const revenue = calculateApplicationRevenue(application, configuration);
      const premiumEstimate = calculateRiskBasedPremium({
        approvedProductionBudgetRupees: currentApplicationBudget(application),
        riskAssessment: savedRiskAssessment,
      });
      premiumEstimate.ratingInputs = {
        approvedProductionBudgetRupees:
          premiumEstimate.approvedProductionBudgetRupees,
        insuredLimitRupees: premiumEstimate.insuredLimitRupees,
        baseRate: premiumEstimate.inputs.baseRate,
        riskLoadingRate: premiumEstimate.riskLoadingRate,
        riskCategory: premiumEstimate.inputs.riskCategory,
        currency: premiumEstimate.currency,
      };
      const shortfallCalculation = calculateRevenueShortfall({
        approvedBenchmarkRupees: body.benchmarkRupees ?? null,
        verifiedEligibleRevenueRupees:
          revenue.includedReceipts.length > 0
            ? revenue.verifiedEligibleRevenueRupees
            : null,
        benchmarkApproved: body.benchmarkApproved === true,
        revenueVerified: revenue.revenueVerified,
        configuration,
      });
      const lossCalculation = calculateIllustrativePayout({
        qualifyingLossEstablished: false,
        requiredEvidenceVerified: false,
        configuration,
      });
      const createdAt = new Date().toISOString();
      const draft = {
        id: randomUUID(),
        applicationId: application.id,
        configurationVersion: configuration.version,
        configurationSnapshot: structuredClone(configuration),
        riskPremiumConfigurationSnapshot: structuredClone(
          boxOfficeConfig.riskBasedPremium,
        ),
        currency: configuration.currency,
        inputs: {
          approvedProductionBudgetRupees:
            premiumEstimate.approvedProductionBudgetRupees,
          insuredLimitRupees: premiumEstimate.insuredLimitRupees,
          baseRate: premiumEstimate.inputs.baseRate,
          riskLoadingRate: premiumEstimate.riskLoadingRate,
          benchmarkRupees: body.benchmarkRupees ?? null,
          benchmarkApproved: body.benchmarkApproved === true,
          eligibleLossRupees: eligibleLossInputRupees,
          deductiblePercentage: configuration.deductiblePercentage,
        },
        revenueCalculation: revenue,
        premiumEstimate,
        shortfallCalculation,
        lossCalculation: {
          ...lossCalculation,
          candidateEligibleLossRupees: eligibleLossInputRupees,
          deductiblePercentage: configuration.deductiblePercentage,
          illustrativePayoutRupees: null,
          approvedPayoutRupees: null,
        },
        decision: {
          status: "illustrative_draft",
          reason: body.reviewerNote.trim(),
          ...(body.benchmarkApproved === true
            ? { benchmarkReason: body.benchmarkDecisionReason.trim() }
            : {}),
          reviewerId: reviewer.id,
          occurredAt: createdAt,
        },
        createdAt,
      };
      application.calculationDrafts ??= [];
      application.calculationDrafts.push(draft);
      application.reviewDecisions ??= [];
      application.reviewDecisions.push({
        decision: "illustrative_calculation_draft_created",
        reason: body.reviewerNote.trim(),
        reviewerId: reviewer.id,
        occurredAt: createdAt,
        calculationDraftId: draft.id,
      });
      application.auditEvents = appendAuditEvent(
        application,
        "illustrative_calculation_draft_created",
        reviewer.id,
        {
          calculationDraftId: draft.id,
          configurationVersion: configuration.version,
          currency: configuration.currency,
          decisionReason: body.reviewerNote.trim(),
        },
      );
      application.updatedAt = createdAt;
    } catch (error) {
      sendJson(response, error.status ?? 422, { error: error.message });
      return;
    }
    await persistStore();
    sendJson(response, 201, {
      calculationDraft: application.calculationDrafts.at(-1),
    });
    return;
  }
  if (riskBasedPremiumMatch && request.method === "POST") {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    const id = decodeURIComponent(riskBasedPremiumMatch[1]);
    const application = store.boxOfficeApplications.find((candidate) => candidate.id === id);
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    if (application.policy) {
      sendJson(response, 409, {
        error: "The issued policy snapshot is fixed; a new premium calculation cannot alter it.",
      });
      return;
    }
    const body = await readJson(request);
    if (!isJsonObject(body)) {
      sendJson(response, 422, { error: "Risk-based premium inputs must be a JSON object." });
      return;
    }
    if (Object.keys(body).length > 0) {
      sendJson(response, 422, {
        error: "Premium inputs are calculated from the saved application and risk assessment; no financial values may be submitted.",
      });
      return;
    }
    let calculation;
    try {
      calculation = createSavedRiskPremiumCalculation(
        application,
        reviewer,
        new Date().toISOString(),
      );
    } catch (error) {
      sendJson(response, error.status ?? 422, { error: error.message });
      return;
    }
    const existingCalculation = application.riskBasedPremiumCalculations?.find(
      (saved) =>
        saved.riskAssessment?.id === calculation.riskAssessment.id &&
        saved.approvedProductionBudgetRupees ===
          calculation.approvedProductionBudgetRupees &&
        saved.configurationVersion === calculation.configurationVersion,
    );
    if (existingCalculation) {
      sendJson(response, 200, {
        premiumCalculation: existingCalculation,
        reused: true,
      });
      return;
    }
    const savedCalculation = calculation;
    const calculatedAt = savedCalculation.calculatedAt;
    const previousAuditEvents = application.auditEvents;
    const previousUpdatedAt = application.updatedAt;
    const hadPremiumCalculations = Array.isArray(
      application.riskBasedPremiumCalculations,
    );
    application.riskBasedPremiumCalculations ??= [];
    application.riskBasedPremiumCalculations.push(savedCalculation);
    application.auditEvents = appendAuditEvent(
      application,
      "risk_based_illustrative_premium_calculated",
      reviewer.id,
      {
        premiumCalculationId: savedCalculation.id,
        riskAssessmentTimestamp: calculation.riskAssessment.assessmentTimestamp,
        riskScore: calculation.riskAssessment.riskScore,
        riskCategory: calculation.riskAssessment.riskCategory,
        approvedProductionBudgetRupees:
          calculation.approvedProductionBudgetRupees,
        revenueThresholdRupees: calculation.revenueThresholdRupees,
        insuredLimitRupees: calculation.insuredLimitRupees,
        basePremiumRupees: calculation.basePremiumRupees,
        riskLoadingRate: calculation.riskLoadingRate,
        riskLoadingPremiumRupees: calculation.riskLoadingPremiumRupees,
        totalPremiumRupees: calculation.totalPremiumRupees,
        currency: calculation.currency,
        configurationVersion: calculation.configurationVersion,
      },
    );
    application.updatedAt = calculatedAt;
    try {
      await persistStore();
    } catch (error) {
      const calculationIndex =
        application.riskBasedPremiumCalculations.findIndex(
          ({ id }) => id === savedCalculation.id,
        );
      if (calculationIndex >= 0) {
        application.riskBasedPremiumCalculations.splice(calculationIndex, 1);
      }
      if (!hadPremiumCalculations &&
        application.riskBasedPremiumCalculations.length === 0
      ) {
        delete application.riskBasedPremiumCalculations;
      }
      if (previousAuditEvents === undefined) {
        delete application.auditEvents;
      } else {
        application.auditEvents = previousAuditEvents;
      }
      if (previousUpdatedAt === undefined) {
        delete application.updatedAt;
      } else {
        application.updatedAt = previousUpdatedAt;
      }
      throw error;
    }
    sendJson(response, 201, { premiumCalculation: savedCalculation });
    return;
  }
  if (indicativePremiumMatch && request.method === "POST") {
    const reviewer = requireUnderwriter(request, response);
    if (!reviewer) return;
    const id = decodeURIComponent(indicativePremiumMatch[1]);
    const application = store.boxOfficeApplications.find((candidate) => candidate.id === id);
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return;
    }
    sendJson(response, 410, {
      error: "Standalone premium estimates are no longer supported. Use the risk-based premium calculation with an assessed risk result.",
    });
    return;
  }
  if (path === "/api/quotes" && request.method === "POST") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in before submitting a quote request." });
      return;
    }
    await createQuote(request, response, user);
    return;
  }
  if (path === "/api/quotes" && request.method === "GET") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to view your quote requests." });
      return;
    }
    const quotes = store.quotes
      .filter((quote) => quote.ownerId === user.id)
      .map(publicQuote);
    sendJson(response, 200, { quotes });
    return;
  }
  const quoteMatch = path.match(/^\/api\/quotes\/([^/]+)$/);
  if (quoteMatch && request.method === "GET") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "Sign in to view this quote request." });
      return;
    }
    const id = decodeURIComponent(quoteMatch[1]);
    const quote = store.quotes.find((candidate) => candidate.id === id);
    if (!quote || quote.ownerId !== user.id) {
      sendJson(response, 404, { error: "Quote request not found." });
      return;
    }
    sendJson(response, 200, { quote: publicQuote(quote) });
    return;
  }
  sendJson(response, 404, { error: "API endpoint not found." });
}

const server = createServer(async (request, response) => {
  try {
    await routeRequest(request, response);
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    if (Number.isInteger(error.status)) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    console.error("CineShield API request failed.");
    sendJson(response, 500, { error: "The request could not be completed." });
  }
});

let databaseConnected = false;
try {
  await connectDB();
  databaseConnected = true;
} catch (error) {
  const reason =
    error instanceof Error &&
    error.message === "MONGODB_URI is missing from environment variables"
      ? error.message
      : error instanceof Error
        ? error.name
        : "Unknown error";
  console.error(
    `MongoDB connection failed (${reason}); CineShield API will not start.`,
  );
  process.exitCode = 1;
}

if (databaseConnected) {
  store = await loadStore();
  server.listen(port, host, () => {
    console.log(`CineShield API listening at http://${host}:${port}`);
  });
}

function shutdown() {
  server.close((error) => {
    if (error) {
      console.error("CineShield API did not shut down cleanly.");
      process.exitCode = 1;
    }
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
