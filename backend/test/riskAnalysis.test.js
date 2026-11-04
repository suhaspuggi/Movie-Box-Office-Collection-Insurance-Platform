import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  ACADEMIC_RISK_BAND_CONFIG,
  analyzeCommercialFilmRisk,
  analyzeFilmFinancials,
  classifyCommercialRiskCategory,
  classifyRiskBand,
  compareHistoricalFilms,
} from "../src/riskAnalysis.js";
import {
  buildHistoricalFinancialData,
  createMovieFinancialDataIndex,
  createMovieFinancialDataService,
} from "../src/movieFinancialDataService.js";
import { handleRiskAnalysisRequest } from "../src/routes/riskAnalysisRoutes.js";

const verifiedFilm = {
  productionBudget: 100,
  budgetCurrency: "INR",
  eligibleRevenue: 75,
  revenueCurrency: "INR",
  revenueSource: "verified-source",
  revenueVerificationStatus: "verified",
};

function fakeRequest(method, body) {
  return {
    method,
    url: "/api/risk-analysis",
    headers: { host: "localhost" },
    body,
  };
}

function fakeResponse() {
  return {
    status: undefined,
    headers: undefined,
    body: undefined,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = JSON.parse(body);
    },
  };
}

async function callRoute(body, options = {}) {
  const response = fakeResponse();
  const request = fakeRequest(options.method ?? "POST", body);
  const handled = await handleRiskAnalysisRequest(request, response, {
    sendJson(target, status, payload, headers = {}) {
      target.writeHead(status, headers);
      target.end(JSON.stringify(payload));
    },
    async readJson() {
      if (options.readJsonError) throw options.readJsonError;
      return body;
    },
    authorizeAnalysis: options.authorizeAnalysis ?? (() => true),
    FilmModel: options.FilmModel,
    tmdbService: options.tmdbService,
    financialDataService: options.financialDataService,
    analyzeCommercial: options.analyzeCommercial,
    loadApplication:
      options.loadApplication ??
      ((id) => ({
        id,
        film: {
          title: "North Star",
          productionBudgetRupees: 12000000,
          language: "Hindi",
          genre: "Drama",
          productionCompany: "North Star Pictures",
          directorName: "Example Director",
          producerNames: ["Example Producer"],
          castNames: ["Example Cast"],
        },
        release: { theatricalDate: "2027-06-15" },
      })),
    saveAssessment: options.saveAssessment ?? ((application, assessment) => ({
      id: "RISK-TEST-SAVED",
      applicationId: application.id,
      assessmentStatus: assessment.assessmentStatus,
      riskScore: assessment.riskScore,
      riskCategory: assessment.riskCategory,
      assessmentTimestamp: assessment.assessmentTimestamp,
      reviewerId: "reviewer-test",
    })),
  });
  return { handled, response };
}

test("risk analysis calculates rounded deterministic metrics and a configured band", () => {
  const result = analyzeFilmFinancials(verifiedFilm);
  assert.equal(result.status, "analyzed");
  assert.deepEqual(result.metrics.revenueToBudgetRatio, {
    value: 0.75,
    unit: "ratio",
  });
  assert.deepEqual(result.metrics.revenueShortfall, {
    value: 25,
    unit: "INR",
  });
  assert.deepEqual(result.metrics.revenueShortfallRatio, {
    value: 0.25,
    unit: "ratio",
  });
  assert.deepEqual(result.metrics.revenuePerformancePercentage, {
    value: 75,
    unit: "percent",
  });
  assert.equal(result.classification.band, "moderate");
  assert.equal("score" in result.classification, false);
  assert.match(result.classification.disclaimer, /not actuarially validated/);
});

test("risk analysis rejects missing, unverified, rejected and mismatched data without a band", () => {
  const cases = [
    [{ ...verifiedFilm, eligibleRevenue: undefined }, /revenue must be present/],
    [
      { ...verifiedFilm, revenueVerificationStatus: "unverified" },
      /must have verified status/,
    ],
    [
      { ...verifiedFilm, revenueVerificationStatus: "rejected" },
      /must have verified status/,
    ],
    [{ ...verifiedFilm, revenueSource: " " }, /revenue source is required/],
    [{ ...verifiedFilm, revenueCurrency: undefined }, /revenue currency is required/],
    [{ ...verifiedFilm, budgetCurrency: undefined }, /budget currency is required/],
    [{ ...verifiedFilm, revenueCurrency: "USD" }, /currencies must match/],
    [{ ...verifiedFilm, productionBudget: -1 }, /budget must be/],
    [{ ...verifiedFilm, eligibleRevenue: -1 }, /revenue must be/],
    [{ ...verifiedFilm, eligibleRevenue: Number.NaN }, /revenue must be/],
  ];
  for (const [input, expectedReason] of cases) {
    const result = analyzeFilmFinancials(input);
    assert.equal(result.status, "insufficient_data");
    assert.equal(result.classification, null);
    assert.ok(result.reasons.some((reason) => expectedReason.test(reason)));
  }
});

test("zero and above-budget revenue are handled without invalid ratios", () => {
  const zeroRevenue = analyzeFilmFinancials({
    ...verifiedFilm,
    eligibleRevenue: 0,
  });
  assert.equal(zeroRevenue.status, "analyzed");
  assert.equal(zeroRevenue.metrics.revenueToBudgetRatio.value, 0);
  assert.equal(zeroRevenue.metrics.revenueShortfall.value, 100);
  assert.equal(zeroRevenue.metrics.revenueShortfallRatio.value, 1);
  assert.equal(zeroRevenue.metrics.revenuePerformancePercentage.value, 0);
  assert.equal(zeroRevenue.classification.band, "high");

  const aboveBudget = analyzeFilmFinancials({
    ...verifiedFilm,
    eligibleRevenue: 150,
  });
  assert.equal(aboveBudget.metrics.revenueToBudgetRatio.value, 1.5);
  assert.equal(aboveBudget.metrics.revenueShortfall.value, 0);
  assert.equal(aboveBudget.metrics.revenueShortfallRatio.value, 0);
  assert.equal(aboveBudget.classification.band, "low");
});

test("zero budget and numeric overflow do not produce NaN or Infinity", () => {
  const zeroBudget = analyzeFilmFinancials({
    ...verifiedFilm,
    productionBudget: 0,
  });
  assert.equal(zeroBudget.status, "insufficient_data");
  assert.match(zeroBudget.reasons[0], /greater than zero/);
  assert.equal(zeroBudget.metrics.revenueToBudgetRatio.value, null);
  assert.equal(zeroBudget.classification, null);

  const overflow = analyzeFilmFinancials({
    ...verifiedFilm,
    productionBudget: Number.MIN_VALUE,
    eligibleRevenue: Number.MAX_VALUE,
  });
  assert.equal(overflow.status, "insufficient_data");
  assert.equal(overflow.classification, null);
});

test("risk classification accepts configurable academic thresholds", () => {
  assert.equal(classifyRiskBand(0.2).band, "low");
  assert.equal(classifyRiskBand(0.200001).band, "moderate");
  assert.equal(classifyRiskBand(0.5).band, "moderate");
  assert.equal(classifyRiskBand(0.500001).band, "high");
  const config = {
    maximumLowShortfallRatio: 0.1,
    maximumModerateShortfallRatio: 0.3,
    disclaimer: "Test-only thresholds.",
  };
  assert.equal(classifyRiskBand(0.1, config).band, "low");
  assert.equal(classifyRiskBand(0.2, config).band, "moderate");
  assert.equal(classifyRiskBand(0.4, config).band, "high");
  assert.throws(() => classifyRiskBand(0.2, {
    maximumLowShortfallRatio: 0.5,
    maximumModerateShortfallRatio: 0.4,
  }), /thresholds must be ordered/);
  assert.throws(
    () => compareHistoricalFilms({}, [], { minimumComparableFilms: 0 }),
    /minimumComparableFilms must be a positive whole number/,
  );
  assert.equal(
    ACADEMIC_RISK_BAND_CONFIG.maximumLowShortfallRatio,
    0.2,
  );
});

test("historical comparison requires enough matching verified comparables", () => {
  const target = {
    ...verifiedFilm,
    _id: new mongoose.Types.ObjectId(),
    language: "Hindi",
    genres: ["Drama"],
  };
  const insufficient = compareHistoricalFilms(target, []);
  assert.equal(insufficient.status, "insufficient_comparables");
  assert.equal(insufficient.statistics, null);

  const comparisons = [1, 2, 3].map((number) => ({
    _id: new mongoose.Types.ObjectId(),
    productionBudget: 100,
    budgetCurrency: "INR",
    eligibleRevenue: number * 10,
    revenueCurrency: "INR",
    revenueSource: "source",
    revenueVerificationStatus: "verified",
    language: "Hindi",
    genres: number === 3 ? ["Drama", "Comedy"] : ["Drama"],
  }));
  comparisons.push({
    ...comparisons[0],
    _id: new mongoose.Types.ObjectId(),
    revenueVerificationStatus: "unverified",
  });
  comparisons.push({
    ...comparisons[0],
    _id: new mongoose.Types.ObjectId(),
    language: "Tamil",
  });
  const compared = compareHistoricalFilms(target, comparisons);
  assert.equal(compared.status, "compared");
  assert.equal(compared.comparableFilmCount, 3);
  assert.equal(compared.statistics.medianRevenueToBudgetRatio, 0.2);
  assert.match(compared.limitation, /no adjustments/);

  const missingSimilarity = compareHistoricalFilms(
    { ...target, genres: [] },
    comparisons,
  );
  assert.equal(missingSimilarity.status, "insufficient_comparables");
});

test("historical comparison excludes self and normalizes comparable labels", () => {
  const targetId = new mongoose.Types.ObjectId();
  const target = {
    ...verifiedFilm,
    _id: targetId,
    language: " Hindi ",
    genres: [" Drama ", " "],
  };
  const self = {
    ...target,
    eligibleRevenue: 500,
  };
  const candidates = [1, 2, 3].map((number) => ({
    productionBudget: 100,
    budgetCurrency: " inr ",
    eligibleRevenue: number * 10,
    revenueCurrency: "INR",
    revenueSource: "source",
    revenueVerificationStatus: "verified",
    language: number === 1 ? "hINDI" : "Hindi",
    genres: number === 2 ? [" drama "] : ["Drama"],
  }));
  const result = compareHistoricalFilms(target, [self, ...candidates]);
  assert.equal(result.status, "compared");
  assert.equal(result.comparableFilmCount, 3);

  const targetWithoutId = { ...target, _id: undefined };
  const candidatesWithoutIds = candidates.map(({ language, genres, ...candidate }) => ({
    ...candidate,
    language,
    genres,
  }));
  const noIds = compareHistoricalFilms(targetWithoutId, candidatesWithoutIds);
  assert.equal(noIds.status, "compared");
  assert.equal(noIds.comparableFilmCount, 3);

  const emptyGenres = compareHistoricalFilms(
    { ...target, genres: [" ", ""] },
    candidates,
  );
  assert.equal(emptyGenres.status, "insufficient_comparables");
});

test("risk-analysis route validates authorization, input and stored IDs", async () => {
  const unauthorized = await callRoute(
    { productionBudget: 100 },
    {
      authorizeAnalysis: (_request, response) => {
        response.writeHead(403, {});
        response.end(JSON.stringify({ error: "Underwriting access is restricted." }));
        return false;
      },
    },
  );
  assert.equal(unauthorized.response.status, 403);

  const invalidBody = await callRoute([]);
  assert.equal(invalidBody.response.status, 400);

  const unknownField = await callRoute({
    ...verifiedFilm,
    evidenceNotes: "must not be accepted",
  });

  assert.equal(unknownField.response.status, 400);

  const malformedFinancial = await callRoute({
    ...verifiedFilm,
    productionBudget: "100",
  });
  assert.equal(malformedFinancial.response.status, 400);

  const malformedJson = await callRoute(null, {
    readJsonError: Object.assign(new Error("bad json"), { status: 400 }),
  });
  assert.equal(malformedJson.response.status, 400);

  const notFound = await callRoute({
    historicalFilmId: new mongoose.Types.ObjectId().toString(),
  }, {
    FilmModel: { findById: async () => null },
  });
  assert.equal(notFound.response.status, 404);

  const invalidId = await callRoute({ historicalFilmId: "bad-id" });
  assert.equal(invalidId.response.status, 400);

  const film = {
    ...verifiedFilm,
    language: "Hindi",
    genres: ["Drama"],
    toObject() {
      return this;
    },
  };
  const filmId = new mongoose.Types.ObjectId().toString();
  const byId = await callRoute({ historicalFilmId: filmId }, {
    FilmModel: {
      findById: async () => film,
      find: () => ({ lean: async () => [] }),
    },
  });
  assert.equal(byId.response.status, 200);
  assert.equal(byId.response.body.status, "analyzed");
  assert.equal(byId.response.body.comparisons.status, "insufficient_comparables");

  const inline = await callRoute(verifiedFilm);
  assert.equal(inline.response.status, 200);
  assert.equal(inline.response.body.status, "analyzed");
  assert.equal(inline.response.body.comparisons.status, "not_requested");

  const databaseFailure = await callRoute({
    historicalFilmId: filmId,
  }, {
    FilmModel: {
      findById: async () => {
        throw new Error("private database detail");
      },
    },
  });
  assert.equal(databaseFailure.response.status, 500);
  assert.doesNotMatch(JSON.stringify(databaseFailure.response.body), /private database detail/);

  const wrongMethod = await callRoute({}, { method: "GET" });
  assert.equal(wrongMethod.response.status, 405);
});

test("commercial risk uses role-specific released history and keeps the application as the insured film", async () => {
  const calls = [];
  let analyzedInput;
  const creditsByPerson = {
    111: {
      cast: [{ id: 101, title: "Cast-only credit", releaseDate: "2024-01-01" }],
      crew: [
        { id: 10, title: "Director Film", releaseDate: "2024-01-01", department: "Directing", job: "Director" },
        { id: 11, title: "Unreleased Director Film", releaseDate: "2028-01-01", department: "Directing", job: "Director" },
        { id: 12, title: "Invalid Date Film", releaseDate: "2024-02-31", department: "Directing", job: "Director" },
        { id: 13, title: "Producer-only credit", releaseDate: "2024-01-01", department: "Production", job: "Producer" },
        { id: 14, title: "Last Eligible Director Film", releaseDate: "2025-12-31", department: "Directing", job: "Director" },
        { id: 15, title: "Current-Year Director Film", releaseDate: "2026-01-01", department: "Directing", job: "Director" },
      ],
    },
    222: {
      cast: [],
      crew: [
        { id: 20, title: "Future Details Film", releaseDate: "2023-01-01", department: "Production", job: "Producer" },
        { id: 21, title: "Director-only credit", releaseDate: "2024-01-01", department: "Directing", job: "Director" },
        { id: 22, title: "Producer Film", releaseDate: "2020-05-01", department: "Production", job: "Producer" },
      ],
    },
    333: {
      cast: [
        { id: 30, title: "Cast Film", releaseDate: "2024-01-01", character: "Lead" },
        { id: 31, title: "Undated Cast Film", releaseDate: "", character: "Lead" },
        { id: 32, title: "Unreleased Cast Film", releaseDate: "2030-01-01", character: "Lead" },
      ],
      crew: [{ id: 33, title: "Producer-only credit", releaseDate: "2024-01-01", department: "Production", job: "Producer" }],
    },
  };
  const movieDetails = {
    10: { id: 10, title: "Director Film", releaseDate: "2024-01-01", budget: 100, revenue: 50 },
    14: { id: 14, title: "Last Eligible Director Film", releaseDate: "2025-12-31", budget: 100, revenue: 50 },
    20: { id: 20, title: "Future Details Film", releaseDate: "2028-01-01", budget: 100, revenue: 500 },
    22: { id: 22, title: "Producer Film", releaseDate: "2020-05-01", budget: 100, revenue: 250 },
    30: { id: 30, title: "Cast Film", releaseDate: "2024-01-01", budget: 100, revenue: 250 },
    301: { id: 301, title: "Released Comparable", releaseDate: "2022-01-01", language: "hi", genres: [{ id: 18, name: "Drama" }], budget: 100, revenue: 250 },
    302: { id: 302, title: "Undated Comparable", releaseDate: "", language: "hi", genres: [{ id: 18, name: "Drama" }], budget: 100, revenue: 250 },
    303: { id: 303, title: "Current-Year Comparable", releaseDate: "2026-03-01", language: "hi", genres: [{ id: 18, name: "Drama" }], budget: 100, revenue: 250 },
  };
  const tmdbService = {
    async getPersonMovieCredits(id) {
      calls.push(`credits:${id}`);
      return creditsByPerson[id];
    },
    async getMovieDetails(id) {
      calls.push(`movie:${id}`);
      return movieDetails[id];
    },
  };
  let persistedAssessment;
  const result = await callRoute(
    {
      commercialRisk: {
        applicationId: "BO-2026-TEST",
        people: [
          { role: "director", name: "Example Director", tmdbPersonId: 111, confirmed: true },
          { role: "producer", name: "Example Producer", tmdbPersonId: 222, confirmed: true },
          { role: "cast", name: "Example Cast", tmdbPersonId: 333, confirmed: true },
        ],
        comparableMovieIds: [301, 302, 303],
      },
    },
    {
      tmdbService,
      analyzeCommercial(input) {
        analyzedInput = input;
        return analyzeCommercialFilmRisk(input);
      },
      saveAssessment(application, assessment) {
        persistedAssessment = {
          id: "RISK-BO-2026-TEST",
          applicationId: application.id,
          assessmentStatus: assessment.assessmentStatus,
          riskScore: assessment.riskScore,
          riskCategory: assessment.riskCategory,
          assessmentTimestamp: assessment.assessmentTimestamp,
          reviewerId: "reviewer-test",
        };
        return persistedAssessment;
      },
    },
  );
  assert.equal(result.response.status, 200);
  assert.equal(result.response.body.status, "insufficient_data");
  assert.equal(result.response.body.assessmentStatus, "INSUFFICIENT_DATA");
  assert.equal(result.response.body.riskScore, null);
  assert.equal(result.response.body.riskCategory, null);
  assert.equal(result.response.body.savedAssessment.id, "RISK-BO-2026-TEST");
  assert.equal(result.response.body.savedAssessment.assessmentStatus, "INSUFFICIENT_DATA");
  assert.equal(persistedAssessment.applicationId, "BO-2026-TEST");
  assert.equal(result.response.body.directorExperienceStatus, "EXPERIENCED");
  assert.match(result.response.body.assessmentTimestamp, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(result.response.body.insuredFilm.title, "North Star");
  assert.equal(result.response.body.insuredFilm.productionCompany, "North Star Pictures");
  assert.equal(result.response.body.insuredFilm.releaseDate, "2027-06-15");
  assert.equal("currentFilmTmdb" in result.response.body, false);
  assert.equal(analyzedInput.film.title, "North Star");
  assert.equal(analyzedInput.film.releaseDate, "2027-06-15");
  assert.deepEqual(analyzedInput.people.map(({ role, films }) => [
    role,
    films.map(({ id }) => id),
  ]), [
    ["director", [14, 10]],
    ["producer", [22]],
    ["cast", [30]],
  ]);
  assert.deepEqual(analyzedInput.comparableFilms.map(({ id }) => id), [301]);
  assert.equal(analyzedInput.historicalCutoffYear, 2025);
  assert.equal(result.response.body.historicalCutoffYear, 2025);
  assert.equal(result.response.body.comparableFilmReview.includedFilmCount, 1);
  assert.deepEqual(calls.filter((call) => call.startsWith("movie:")).sort(), [
    "movie:10",
    "movie:14",
    "movie:20",
    "movie:22",
    "movie:30",
    "movie:301",
    "movie:302",
    "movie:303",
  ]);
  assert.equal(result.response.body.tmdbData.people[0].films[0].revenue, 50);
  assert.match(result.response.body.disclaimer, /unverified/);
});

test("commercial risk feeds INR-normalized dataset evidence into the existing score", async () => {
  let analyzedInput;
  const financialDataIndex = createMovieFinancialDataIndex({
    workbookRows: [{
      Movie_Name: "History Film",
      Year: 2020,
      Language: "Hindi",
      Industry: "Bollywood",
      Budget_Cr: 15,
      Collection_India_Cr: 28,
      Collection_Overseas_Cr: 4,
      Collection_Worldwide_Cr: 32,
    }],
  });
  const result = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      people: [{
        role: "director",
        name: "Example Director",
        tmdbPersonId: 111,
        confirmed: true,
      }],
      comparableMovieIds: [],
    },
  }, {
    tmdbService: {
      async getPersonMovieCredits(id) {
        assert.equal(id, 111);
        return {
          cast: [],
          crew: [{
            id: 901,
            title: "History Film",
            releaseDate: "2020-06-01",
            language: "hi",
            department: "Directing",
            job: "Director",
          }],
        };
      },
      async getMovieDetails(id) {
        assert.equal(id, 901);
        return {
          id,
          title: "History Film",
          releaseDate: "2020-06-01",
          language: "hi",
          budget: null,
          revenue: null,
        };
      },
    },
    financialDataService: financialDataIndex,
    analyzeCommercial(input) {
      analyzedInput = input;
      return analyzeCommercialFilmRisk(input);
    },
  });

  assert.equal(result.response.status, 200);
  assert.equal(analyzedInput.people[0].films[0].budget, null);
  assert.equal(analyzedInput.people[0].films[0].revenue, null);
  assert.equal(analyzedInput.people[0].films[0].financialData.datasetRecords.length, 1);
  const returnedFilm = result.response.body.tmdbData.people[0].films[0];
  assert.equal(returnedFilm.financialData.budget.tmdb, null);
  assert.equal(returnedFilm.financialData.budget.fallbackStatus, "dataset_fallback");
  assert.equal(returnedFilm.financialData.budget.fallbackCandidates[0].value, 15);
  assert.equal(returnedFilm.financialData.budget.fallbackCandidates[0].unit, "crore; currency unspecified");
  assert.equal(returnedFilm.financialData.revenue, null);
  assert.equal(returnedFilm.financialData.boxOfficeCollections.length, 3);
  assert.equal(result.response.body.datasetFinancialAnalysis.historicalMoviesRetrieved, 1);
  assert.equal(result.response.body.datasetFinancialAnalysis.historicalMoviesEnriched, 1);
  assert.equal(result.response.body.datasetFinancialAnalysis.datasetPerformanceComparisonCount, 3);
  assert.equal(result.response.body.datasetFinancialAnalysis.usedInRiskScore, true);
  assert.equal(result.response.body.riskScore, 55);
  assert.equal(result.response.body.factorBreakdown.find(
    ({ key }) => key === "directorHistory",
  ).score, 55);
  assert.equal(analyzedInput.people[0].films[0].financialData.datasetRecords[0]
    .metrics.budget.normalizedINR, 150000000);
});

test("risk assessment automatically matches the three confirmed CSV history records", async () => {
  const expectedRecords = [
    { id: 901, title: "Bhool Bhulaiyaa 3", date: "2024-11-01" },
    { id: 902, title: "Fukrey 3", date: "2023-09-28" },
    { id: 903, title: "Fukrey Returns", date: "2017-12-08" },
  ];
  const financialDataService = createMovieFinancialDataService();
  let analyzedInput;
  const result = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      people: [{
        role: "director",
        name: "Example Director",
        tmdbPersonId: 111,
        confirmed: true,
      }],
      comparableMovieIds: [],
    },
  }, {
    financialDataService,
    tmdbService: {
      async getPersonMovieCredits() {
        return {
          cast: [],
          crew: expectedRecords.map(({ id, title, date }) => ({
            id,
            title,
            releaseDate: date,
            department: "Directing",
            job: "Director",
          })),
        };
      },
      async getMovieDetails(id) {
        const { title, date } = expectedRecords.find((record) => record.id === id);
        return {
          id,
          title,
          releaseDate: date,
          language: "hi",
          budget: null,
          revenue: null,
        };
      },
    },
    analyzeCommercial(input) {
      analyzedInput = input;
      return analyzeCommercialFilmRisk(input);
    },
  });

  assert.equal(result.response.status, 200);
  assert.equal(analyzedInput.people[0].films.length, 3);
  assert.deepEqual(
    analyzedInput.people[0].films.map(({ financialData }) =>
      financialData.datasetRecords[0]?.sourceId,
    ),
    ["cinelytics-bollywood", "cinelytics-bollywood", "cinelytics-bollywood"],
  );
  assert.equal(result.response.body.datasetFinancialAnalysis.historicalMoviesRetrieved, 3);
  assert.equal(result.response.body.datasetFinancialAnalysis.historicalMoviesEnriched, 3);
  assert.equal(result.response.body.datasetFinancialAnalysis.moviesWithUnavailableFinancialData, 0);
  assert.equal(result.response.body.datasetFinancialAnalysis.datasetPerformanceComparisonCount, 6);
  assert.equal(result.response.body.datasetFinancialAnalysis.scoredComparisonCount, 6);
  assert.equal(result.response.body.datasetFinancialAnalysis.usedInRiskScore, true);
  assert.ok(
    result.response.body.datasetFinancialAnalysis.performanceComparisons.every(
      (comparison) =>
        comparison.usedInRiskScore &&
        comparison.factorKeys.includes("directorHistory") &&
        comparison.riskScore === 30,
    ),
  );
  assert.deepEqual(
    result.response.body.tmdbData.people[0].films.map(({ financialData }) => [
      financialData.datasetRecords[0].metrics.budget.value,
      financialData.datasetRecords[0].metrics.indiaGross.value,
      financialData.datasetRecords[0].metrics.worldwideGross.value,
    ]),
    [
      [1500000000, 3113500000, 4003500000],
      [400000000, 1132500000, 1277500000],
      [290000000, 1000900000, 1122805000],
    ],
  );
  assert.equal(result.response.body.riskScore, 30);
});

test("commercial risk loads the saved application by ID and ignores client-supplied application data", async () => {
  let loadedApplicationId;
  const savedApplication = {
    id: "BO-SAVED-APP",
    film: {
      title: "Saved Insured Film",
      productionBudgetRupees: 12000000,
      language: "Hindi",
      genre: "Drama",
      productionCompany: "Saved Production Co",
      territory: "India",
      productionStatus: "Post-production",
      directorName: "Saved Director",
      producerNames: ["Saved Producer"],
      castNames: ["Saved Cast"],
    },
    release: { theatricalDate: "2027-06-15" },
    verifiedEligibleRevenueRupees: 6500000,
    revenueStreams: [{
      category: "theatrical_distribution",
      classification: "contracted",
      currency: "INR",
      declaredNetProducerRevenue: 7000000,
      acceptanceStatus: "accepted",
      verificationStatus: "verified",
      evidenceReference: "saved-settlement-ref",
    }],
  };
  const result = await callRoute({
    commercialRisk: {
      applicationId: "BO-SAVED-APP",
      people: [],
      comparableMovieIds: [],
      productionCompany: {
        name: "Saved Production Co",
        tmdbCompanyId: 456,
        confirmed: true,
      },
    },
  }, {
    loadApplication(id) {
      loadedApplicationId = id;
      return savedApplication;
    },
    tmdbService: {
      async getCompanyMovies(id) {
        assert.equal(id, 456);
        return [{ id: 900, title: "Production Co Historical Film", releaseDate: "2020-01-01" }];
      },
      async getMovieDetails(id) {
        assert.equal(id, 900);
        return {
          id,
          title: "Production Co Historical Film",
          releaseDate: "2020-01-01",
          budget: null,
          revenue: null,
        };
      },
    },
  });
  assert.equal(result.response.status, 200);
  assert.equal(loadedApplicationId, "BO-SAVED-APP");
  assert.equal(result.response.body.insuredFilm.title, "Saved Insured Film");
  assert.equal(result.response.body.insuredFilm.productionCompany, "Saved Production Co");
  assert.equal(result.response.body.insuredFilm.territory, "India");
  assert.equal(result.response.body.insuredFilm.productionBudgetRupees, 12000000);
  assert.equal(result.response.body.tmdbData.productionCompany.films[0].title, "Production Co Historical Film");
  assert.equal(result.response.body.financialAssessment.status, "analyzed");
  assert.deepEqual(
    result.response.body.financialAssessment.revenueEvidenceReferences,
    ["saved-settlement-ref"],
  );
  assert.equal(
    result.response.body.financialAssessment.metrics.eligibleRevenue.value,
    6500000,
  );
  assert.equal(
    result.response.body.applicationCompleteness.fields.find(
      ({ key }) => key === "verifiedRevenueEvidence",
    ).present,
    true,
  );

  let loadedForUntrustedRequest = false;
  const untrusted = await callRoute({
    commercialRisk: {
      applicationId: "BO-SAVED-APP",
      people: [],
      comparableMovieIds: [],
      application: { film: { title: "Forged insured film" } },
    },
  }, {
    loadApplication() {
      loadedForUntrustedRequest = true;
      return savedApplication;
    },
    tmdbService: {},
  });
  assert.equal(untrusted.response.status, 400);
  assert.equal(loadedForUntrustedRequest, false);
});

test("commercial risk does not convert missing TMDB financial data into low risk", () => {
  const result = analyzeCommercialFilmRisk({
    film: { title: "Unlisted Film", productionBudgetRupees: 10000000 },
    people: [],
    comparableFilms: [{ title: "Unknown", budget: null, revenue: null }],
  });
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.assessmentStatus, "INSUFFICIENT_DATA");
  assert.equal(result.riskScore, null);
  assert.equal(result.riskCategory, null);
  assert.equal(result.confidence, 0);
  assert.equal(result.dataQuality.dataCompletenessPercent, 0);
  assert.equal(result.dataQuality.confidenceScore, 0);
  assert.equal(result.dataQuality.confidenceLevel, "low");
  assert.ok(result.missingInformation.length >= 5);
  assert.ok(result.factorBreakdown.every((factor) => !factor.available));
});

test("commercial risk category boundaries are 34, 35, 64, and 65", () => {
  assert.equal(classifyCommercialRiskCategory(34), "low");
  assert.equal(classifyCommercialRiskCategory(35), "moderate");
  assert.equal(classifyCommercialRiskCategory(64), "moderate");
  assert.equal(classifyCommercialRiskCategory(65), "high");
  assert.throws(() => classifyCommercialRiskCategory(101), /between 0 and 100/);
});

test("valid dataset financial changes alter factor and final risk scores without double-counting movies", () => {
  function assessIndiaGross(indiaGross) {
    const index = createMovieFinancialDataIndex({
      csvRows: [{
        Title: "Historical Example",
        Year: 2020,
        Budget: "100000000",
        "India Gross": String(indiaGross),
        "Worldwide Gross_scraped": "",
      }],
    });
    const lookup = index.lookup({
      title: "Historical Example",
      releaseYear: 2020,
    });
    const film = {
      id: 700,
      title: "Historical Example",
      releaseDate: "2020-01-01",
      budget: null,
      revenue: null,
    };
    film.financialData = buildHistoricalFinancialData(film, lookup);
    return analyzeCommercialFilmRisk({
      film: { title: "New Film", language: "Hindi", genre: "Drama" },
      people: [
        { role: "director", films: [film, { ...film }] },
      ],
      comparableFilms: [],
    });
  }

  const belowThreshold = assessIndiaGross(50000000);
  const aboveThreshold = assessIndiaGross(150000000);
  const lowFactor = belowThreshold.factorBreakdown.find(
    ({ key }) => key === "directorHistory",
  );
  const moderateFactor = aboveThreshold.factorBreakdown.find(
    ({ key }) => key === "directorHistory",
  );

  assert.equal(lowFactor.financialFilmCount, 1);
  assert.equal(lowFactor.metricBreakdown.indiaGross.comparisonCount, 1);
  assert.equal(lowFactor.score, 80);
  assert.equal(moderateFactor.score, 55);
  assert.equal(belowThreshold.riskScore, 80);
  assert.equal(aboveThreshold.riskScore, 55);
  assert.equal(lowFactor.effectiveWeightPercent, 100);
  assert.equal(lowFactor.contributionToOverallRiskScore, 80);
  assert.equal(
    belowThreshold.scoringMethodology.availableFactorWeightsAreNormalized,
    true,
  );
});

test("multiple available factors use only their configured weights in the overall average", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [
      {
        Title: "Director Ratio Film",
        Year: 2020,
        Budget: "100000000",
        "India Gross": "50000000",
        "Worldwide Gross_scraped": "",
      },
      {
        Title: "Cast Ratio Film",
        Year: 2021,
        Budget: "100000000",
        "India Gross": "300000000",
        "Worldwide Gross_scraped": "",
      },
    ],
  });
  const makeFilm = (id, title, year) => {
    const film = {
      id,
      title,
      releaseDate: `${year}-06-01`,
      language: "hi",
      genres: [{ name: "Drama" }],
      budget: null,
      revenue: null,
    };
    film.financialData = buildHistoricalFinancialData(
      film,
      index.lookup({ title, releaseYear: year, language: "hi" }),
    );
    return film;
  };
  const directorFilm = makeFilm(778, "Director Ratio Film", 2020);
  const castFilm = makeFilm(779, "Cast Ratio Film", 2021);
  const result = analyzeCommercialFilmRisk({
    film: { title: "New Film", language: "Hindi", genre: "Drama" },
    people: [
      { role: "director", films: [directorFilm] },
      { role: "cast", films: [castFilm] },
    ],
    comparableFilms: [],
  });
  const directorFactor = result.factorBreakdown.find(({ key }) => key === "directorHistory");
  const castFactor = result.factorBreakdown.find(({ key }) => key === "castHistory");

  assert.equal(directorFactor.score, 80);
  assert.equal(castFactor.score, 30);
  assert.equal(result.riskScore, 61);
  assert.equal(directorFactor.effectiveWeightPercent, 62.5);
  assert.equal(castFactor.effectiveWeightPercent, 37.5);
  assert.equal(result.assessmentStatus, "ASSESSED");
});

test("reviewer-confirmed debut director does not add risk when other historical factors are available", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [{
      Title: "Cast History Film",
      Year: 2020,
      Budget: "100000000",
      "India Gross": "50000000",
      "Worldwide Gross_scraped": "",
    }],
  });
  const film = {
    id: 777,
    title: "Cast History Film",
    releaseDate: "2020-06-01",
    language: "hi",
    genres: [{ name: "Drama" }],
    budget: null,
    revenue: null,
  };
  film.financialData = buildHistoricalFinancialData(
    film,
    index.lookup({ title: film.title, releaseYear: 2020, language: "hi" }),
  );
  const result = analyzeCommercialFilmRisk({
    film: { title: "New Film", language: "Hindi", genre: "Drama" },
    directorExperienceStatus: "DEBUT",
    people: [
      { role: "director", films: [] },
      { role: "cast", films: [film] },
    ],
    comparableFilms: [],
  });

  assert.equal(result.directorExperienceStatus, "DEBUT");
  assert.equal(result.factorBreakdown.find(({ key }) => key === "directorHistory").available, false);
  assert.equal(result.factorBreakdown.find(({ key }) => key === "castHistory").score, 80);
  assert.equal(result.riskScore, 80);
  assert.match(result.missingInformation.join(" "), /debut.*without a negative score/i);
});

test("debut director without other usable evidence remains unassessed", () => {
  const result = analyzeCommercialFilmRisk({
    film: { title: "New Film" },
    directorExperienceStatus: "DEBUT",
    people: [{ role: "director", films: [] }],
    comparableFilms: [],
  });

  assert.equal(result.directorExperienceStatus, "DEBUT");
  assert.equal(result.assessmentStatus, "INSUFFICIENT_DATA");
  assert.equal(result.riskScore, null);
  assert.equal(result.riskCategory, null);
});

test("experienced director status requires returned released history and reports unsupported claims as unknown", () => {
  const result = analyzeCommercialFilmRisk({
    film: { title: "New Film" },
    directorExperienceStatus: "EXPERIENCED",
    people: [{ role: "director", films: [] }],
    comparableFilms: [],
  });

  assert.equal(result.directorExperienceStatus, "UNKNOWN");
  assert.ok(result.missingInformation.some((item) => /conflicts with the returned released-credit history/.test(item)));
});

test("2026 history is excluded from role, comparable, financial, and score calculations while preserving insured film", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [
      {
        Title: "Eligible Historical Film",
        Year: 2025,
        Budget: "100000000",
        "India Gross": "50000000",
        "Worldwide Gross_scraped": "60000000",
      },
      {
        Title: "Excluded Current-Year Film",
        Year: 2026,
        Budget: "100000000",
        "India Gross": "300000000",
        "Worldwide Gross_scraped": "400000000",
      },
    ],
  });
  const makeFilm = (id, title, year) => {
    const film = {
      id,
      title,
      releaseDate: `${year}-06-01`,
      language: "hi",
      genres: [{ name: "Drama" }],
      budget: null,
      revenue: null,
    };
    film.financialData = buildHistoricalFinancialData(
      film,
      index.lookup({ title, releaseYear: year, language: "hi" }),
    );
    return film;
  };
  const eligible = makeFilm(2025, "Eligible Historical Film", 2025);
  const excluded = makeFilm(2026, "Excluded Current-Year Film", 2026);
  const insuredFilm = {
    title: "Current insured application",
    releaseDate: "2027-06-15",
    language: "Hindi",
    genre: "Drama",
    productionBudgetRupees: 12000000,
  };
  const sharedInput = {
    film: insuredFilm,
    people: [
      { role: "director", films: [eligible, excluded] },
      { role: "producer", films: [eligible, excluded] },
      { role: "cast", films: [eligible, excluded] },
    ],
    comparableFilms: [eligible, excluded],
    productionCompany: { films: [eligible, excluded] },
  };
  const filteredResult = analyzeCommercialFilmRisk(sharedInput);
  const resultIncluding2026 = analyzeCommercialFilmRisk(sharedInput, {
    historicalCutoffYear: 2026,
  });
  const eligibleOnlyResult = analyzeCommercialFilmRisk({
    ...sharedInput,
    people: sharedInput.people.map((person) => ({
      ...person,
      films: [eligible],
    })),
    comparableFilms: [eligible],
    productionCompany: { films: [eligible] },
  });

  assert.deepEqual(sharedInput.film, insuredFilm);
  assert.equal(filteredResult.historicalCutoffYear, 2025);
  assert.equal(filteredResult.dataQuality.historicalMoviesRetrieved, 1);
  assert.equal(filteredResult.dataQuality.datasetRecordCount, 1);
  assert.equal(filteredResult.dataQuality.datasetPerformanceComparisonCount, 2);
  for (const factorKey of [
    "directorHistory",
    "producerHistory",
    "castHistory",
    "productionCompanyHistory",
    "comparableFilmPerformance",
  ]) {
    const factor = filteredResult.factorBreakdown.find(({ key }) => key === factorKey);
    assert.equal(factor.financialFilmCount, 1, factorKey);
    assert.deepEqual(factor.financialComparisons.map(({ movieId }) => movieId), [2025, 2025]);
  }
  assert.equal(filteredResult.riskScore, eligibleOnlyResult.riskScore);
  assert.equal(filteredResult.dataQuality.confidenceScore, eligibleOnlyResult.dataQuality.confidenceScore);
  assert.equal(filteredResult.riskScore, 80);
  assert.equal(resultIncluding2026.riskScore, 55);
});

test("unknown-currency TMDB values and cross-source pairs are excluded from the risk factors", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [{
      Title: "Cross Source Film",
      Year: 2020,
      Budget: "100000000",
      "India Gross": "",
      "Worldwide Gross_scraped": "",
    }],
  });
  const lookup = index.lookup({
    title: "Cross Source Film",
    releaseYear: 2020,
  });
  const film = {
    id: 701,
    title: "Cross Source Film",
    releaseDate: "2020-01-01",
    budget: 100000000,
    revenue: 300000000,
    financialData: buildHistoricalFinancialData(
      { budget: 100000000, revenue: 300000000 },
      lookup,
    ),
  };
  const result = analyzeCommercialFilmRisk({
    film: { title: "New Film" },
    people: [{ role: "director", films: [film] }],
    comparableFilms: [],
  });

  assert.equal(film.financialData.tmdbFinancialEvidence.budget.normalizedINR, null);
  assert.equal(film.financialData.tmdbFinancialEvidence.gross, null);
  assert.equal(result.factorBreakdown.find(
    ({ key }) => key === "directorHistory",
  ).available, false);
  assert.equal(result.assessmentStatus, "INSUFFICIENT_DATA");
  assert.equal(result.riskScore, null);
  assert.equal(result.riskCategory, null);
  assert.equal(result.dataQuality.confidenceScore, 0);
});

test("commercial risk excludes confirmed comparables with mismatched genre or language", () => {
  const result = analyzeCommercialFilmRisk({
    film: { title: "North Star", language: "Hindi", genre: "Drama" },
    people: [],
    comparableFilms: [
      {
        releaseDate: "2025-01-01",
        title: "Wrong language",
        language: "ta",
        genres: [{ name: "Drama" }],
        budget: 100,
        revenue: 300,
      },
      {
        releaseDate: "2025-01-01",
        title: "Wrong genre",
        language: "hi",
        genres: [{ name: "Comedy" }],
        budget: 100,
        revenue: 300,
      },
    ],
  });
  assert.equal(result.comparableFilmReview.includedFilmCount, 0);
  assert.equal(result.factorBreakdown[0].available, false);
  assert.equal(result.comparableFilmReview.excludedFilms.length, 2);
  assert.ok(result.missingInformation.some((item) => item.includes("Wrong language")));
});

test("commercial risk validates confirmed matches and maps TMDB failures", async () => {
  let tmdbCalled = false;
  const releasedInsuredApplication = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      people: [],
      comparableMovieIds: [],
    },
  }, {
    loadApplication: (id) => ({
      id,
      film: { title: "Already Released", productionBudgetRupees: 100 },
      release: { theatricalDate: "2020-01-01" },
    }),
    tmdbService: {
      async getPersonMovieCredits() {
        tmdbCalled = true;
        return { cast: [], crew: [] };
      },
    },
  });
  assert.equal(releasedInsuredApplication.response.status, 422);
  assert.equal(tmdbCalled, false);

  const removedInsuredFilmMatch = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      people: [],
      comparableMovieIds: [],
      currentFilmTmdbId: 123,
    },
  }, {
    tmdbService: {},
  });
  assert.equal(removedInsuredFilmMatch.response.status, 400);
  assert.ok(
    removedInsuredFilmMatch.response.body.details.some((message) =>
      message.includes("currentFilmTmdbId"),
    ),
  );

  const unconfirmed = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      people: [{
        role: "director",
        name: "Example Director",
        tmdbPersonId: 111,
        confirmed: false,
      }],
      comparableMovieIds: [],
    },
  }, {
    tmdbService: {
      async getPersonMovieCredits() {
        throw new Error("must not be called");
      },
    },
  });
  assert.equal(unconfirmed.response.status, 400);
  assert.ok(unconfirmed.response.body.details.some((message) => message.includes("confirmed")));

  const invalidDirectorExperienceStatus = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      directorExperienceStatus: "NEW",
      people: [],
      comparableMovieIds: [],
    },
  }, {
    tmdbService: {},
  });
  assert.equal(invalidDirectorExperienceStatus.response.status, 400);
  assert.ok(invalidDirectorExperienceStatus.response.body.details.some((message) => message.includes("Director experience status")));

  const wrongApplicationPerson = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      people: [{
        role: "director",
        name: "Different Director",
        tmdbPersonId: 111,
        confirmed: true,
      }],
      comparableMovieIds: [],
    },
  }, {
    tmdbService: {
      async getPersonMovieCredits() {
        throw new Error("must not be called");
      },
    },
  });
  assert.equal(wrongApplicationPerson.response.status, 400);
  assert.ok(wrongApplicationPerson.response.body.details.some((message) => message.includes("saved on this application")));

  const unknownApplication = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-MISSING",
      people: [],
      comparableMovieIds: [],
    },
  }, {
    loadApplication: () => null,
    tmdbService: {},
  });
  assert.equal(unknownApplication.response.status, 404);

  const failedLookup = await callRoute({
    commercialRisk: {
      applicationId: "BO-2026-TEST",
      people: [{
        role: "director",
        name: "Example Director",
        tmdbPersonId: 111,
        confirmed: true,
      }],
      comparableMovieIds: [],
    },
  }, {
    tmdbService: {
      async getPersonMovieCredits() {
        throw Object.assign(new Error("token details"), { status: 503 });
      },
    },
  });
  assert.equal(failedLookup.response.status, 503);
  assert.doesNotMatch(JSON.stringify(failedLookup.response.body), /token details/);
});
