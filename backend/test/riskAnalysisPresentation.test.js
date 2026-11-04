import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  formatReportedAmount,
  getHistoricalCurrencyDescription,
  getHistoricalMovieFinancialDisplay,
  getHistoricalMetricStatus,
  getHistoricalMetricScoringStatus,
  getRiskConclusionAndReviewerGuidance,
  getPreviousMoviePerformance,
  summarizeHistoricalPerformance,
} from "../../frontend/src/riskAnalysisPresentation.js";

test("historical presentation deduplicates released evidence and excludes the insured film and unreleased credits", () => {
  const analysis = {
    insuredFilm: { title: "New Insured Film", releaseDate: "2099-12-31" },
    tmdbData: {
      people: [
        {
          role: "director",
          name: "Director",
          films: [
            { id: 1, title: "Released Film", releaseDate: "2020-01-10", budget: 120, revenue: 450 },
            { id: 2, title: "Unreleased Film", releaseDate: "2099-01-01", budget: 200, revenue: 300 },
            { id: 3, title: "Undated Film", releaseDate: "", budget: null, revenue: null },
          ],
        },
        {
          role: "cast",
          name: "Actor",
          films: [{ id: 1, title: "Released Film", releaseDate: "2020-01-10", budget: 120, revenue: 450 }],
        },
      ],
      productionCompany: {
        films: [{ id: 4, title: "Company Film", releaseDate: "2019-04-02", budget: null, revenue: null }],
      },
      comparableFilms: [
        { id: 1, title: "Released Film", releaseDate: "2020-01-10", budget: 120, revenue: 450 },
      ],
    },
  };

  const movies = getPreviousMoviePerformance(analysis, "2025-01-01");
  assert.deepEqual(movies.map(({ id }) => id), [1, 4]);
  assert.deepEqual(movies[1].evidenceContexts, ["Production company"]);
  assert.deepEqual(movies[0].evidenceContexts, [
    "director: Director",
    "cast: Actor",
    "Comparable film",
  ]);
  assert.equal(movies[0].releaseYear, "2020");
  assert.equal(movies[0].dataStatus, "Available");
  assert.equal(movies[0].financialDataStatus, "Unverified");
  assert.equal(movies[1].financialDataStatus, "Missing");
});

test("historical table presentation retains 2025 films and excludes 2026 films", () => {
  const movies = getPreviousMoviePerformance({
    historicalCutoffYear: 2025,
    tmdbData: {
      people: [{
        role: "director",
        name: "Director",
        films: [
          { id: 2025, title: "Eligible Film", releaseDate: "2025-12-31" },
          { id: 2026, title: "Excluded Film", releaseDate: "2026-01-01" },
        ],
      }],
    },
  }, "2026-12-31");

  assert.deepEqual(movies.map(({ id }) => id), [2025]);
  assert.equal(movies[0].title, "Eligible Film");
});

test("summary does not mistake TMDB revenue for box-office collections", () => {
  const movies = getPreviousMoviePerformance({
    tmdbData: {
      people: [{
        role: "director",
        name: "Director",
        films: [{ id: 1, title: "Film", releaseDate: "2020-01-10", budget: 120, revenue: 450 }],
      }],
    },
  }, "2025-01-01");

  const summary = summarizeHistoricalPerformance({
    factorBreakdown: [
      { key: "directorHistory", label: "Director history", score: 30, available: true },
      { key: "castHistory", label: "Cast history", score: 80, available: true },
      { key: "producerHistory", label: "Producer history", score: 50, available: false },
    ],
  }, movies);
  assert.equal(summary.movieCount, 1);
  assert.equal(summary.totalReportedCollection, null);
  assert.equal(summary.averageReportedCollection, null);
  assert.deepEqual(summary.strongPerformances.map(({ key }) => key), ["directorHistory"]);
  assert.deepEqual(summary.weakPerformances.map(({ key }) => key), ["castHistory"]);
  assert.equal(formatReportedAmount(null), "Not available");
  assert.equal(formatReportedAmount(450), "450");
});

test("summary only totals explicit box-office fields sharing a currency", () => {
  const movies = [
    { boxOfficeCollection: 100, boxOfficeCollectionCurrency: "INR" },
    { boxOfficeCollection: 300, boxOfficeCollectionCurrency: "inr" },
  ];

  const summary = summarizeHistoricalPerformance({}, movies);
  assert.equal(summary.totalReportedCollection, 400);
  assert.equal(summary.averageReportedCollection, 200);
  assert.equal(summary.collectionCurrency, "INR");
  assert.equal(
    summarizeHistoricalPerformance({}, [
      ...movies,
      { boxOfficeCollection: 10, boxOfficeCollectionCurrency: "USD" },
    ]).totalReportedCollection,
    null,
  );
});

test("presentation exposes source-aware fallback candidates without converting missing values to zero", () => {
  const movie = {
    id: 8,
    title: "Dataset Film",
    releaseDate: "2020-05-01",
    budget: null,
    revenue: null,
    financialData: {
      status: "matched",
      sourceAvailability: [{
        sourceId: "pan-india-cinema",
        name: "Pan-India Cinema workbook",
        status: "available",
        recordCount: 141,
      }],
      budget: {
        tmdb: null,
        datasetCandidates: [{
          value: 12,
          metric: "Budget_Cr",
          source: "Pan-India Cinema workbook",
          sourceId: "pan-india-cinema",
          unit: "crore; currency unspecified",
          currency: null,
          verificationStatus: "unverified",
        }],
        fallbackCandidates: [{
          value: 12,
          metric: "Budget_Cr",
          source: "Pan-India Cinema workbook",
          sourceId: "pan-india-cinema",
          unit: "crore; currency unspecified",
          currency: null,
          verificationStatus: "unverified",
        }],
        fallbackStatus: "dataset_fallback",
      },
      revenue: null,
      boxOfficeCollections: [{
        value: 20,
        metric: "Collection_India_Cr",
        source: "Pan-India Cinema workbook",
        sourceId: "pan-india-cinema",
        unit: "crore; currency unspecified",
        currency: null,
        verificationStatus: "unverified",
      }],
      warnings: [],
    },
  };
  const historical = getPreviousMoviePerformance({
    tmdbData: { people: [{ role: "director", name: "Director", films: [movie] }] },
  }, "2025-01-01")[0];
  const financialDisplay = getHistoricalMovieFinancialDisplay(historical);

  assert.equal(historical.financialDataStatus, "Unverified");
  assert.equal(financialDisplay.budget, null);
  assert.equal(financialDisplay.datasetBudgetCandidates[0].value, 12);
  assert.equal(financialDisplay.budgetFallbackCandidates[0].value, 12);
  assert.equal(financialDisplay.revenue, null);
  assert.equal(financialDisplay.boxOfficeCollections[0].value, 20);
});

test("metric data status distinguishes missing, unverified, available, and conflicting sources", () => {
  assert.equal(getHistoricalMetricStatus([]), "Missing");
  assert.equal(getHistoricalMetricStatus([
    { value: 12, normalizedINR: 12, verificationStatus: "unverified" },
  ]), "Unverified");
  assert.equal(getHistoricalMetricStatus([
    { value: 12, normalizedINR: 12, verificationStatus: "unverified" },
    { value: 15, normalizedINR: 15, verificationStatus: "unverified" },
  ]), "Conflict");
  assert.equal(getHistoricalMetricStatus([
    { value: 12, unit: "crore", currency: null },
    { value: 15, unit: "crore", currency: null },
  ]), "Conflict");
  assert.equal(getHistoricalMetricStatus([
    { value: 12, normalizedINR: 12, verificationStatus: "verified" },
  ]), "Available");
});

test("unverified metric is used only when exact backend metadata confirms its contribution", () => {
  const candidate = {
    sourceId: "pan-india-cinema",
    rowNumber: 8,
    value: 12,
    normalizedINR: 120000000,
    verificationStatus: "unverified",
  };
  const backendComparison = {
    sourceId: "pan-india-cinema",
    rowNumber: 8,
    metric: "indiaGross",
    usedInRiskScore: true,
  };

  assert.equal(getHistoricalMetricStatus([candidate]), "Unverified");
  assert.equal(
    getHistoricalMetricScoringStatus(candidate, "indiaGross", [backendComparison]),
    "Used in risk score",
  );
  assert.equal(
    getHistoricalMetricScoringStatus(candidate, "indiaGross", [
      { ...backendComparison, usedInRiskScore: false },
    ]),
    "Not used in risk score",
  );
  assert.equal(
    getHistoricalMetricScoringStatus(candidate, "indiaGross", []),
    "Attribution unavailable",
  );
  assert.equal(
    getHistoricalMetricScoringStatus(candidate, "worldwideGross", [backendComparison]),
    "Attribution unavailable",
  );
  assert.equal(
    getHistoricalMetricScoringStatus(candidate, "indiaGross", [{
      sourceId: candidate.sourceId,
      rowNumber: candidate.rowNumber,
      metric: "indiaGross",
    }]),
    "Attribution unavailable",
  );
  assert.equal(
    getHistoricalMetricScoringStatus(
      { ...candidate, sourceId: "different-source" },
      "indiaGross",
      [backendComparison],
    ),
    "Attribution unavailable",
  );
  assert.equal(
    getHistoricalMetricScoringStatus(null, "indiaGross", [backendComparison]),
    "Attribution unavailable",
  );
});

test("undocumented source currency and project INR assumption are explained separately", () => {
  assert.equal(
    getHistoricalCurrencyDescription({
      value: 12,
      currency: null,
      currencyStatus: "INR — project assumption; source currency not explicitly documented",
    }),
    "Currency not documented. INR is a project assumption for academic demonstration, not verified source currency.",
  );
  assert.equal(
    getHistoricalCurrencyDescription({
      value: 12,
      currency: null,
      currencyStatus: "currency unknown; excluded from INR calculations",
    }),
    "Currency not documented. currency unknown; excluded from INR calculations",
  );
});

test("risk conclusion dynamically summarizes moderate risk, low confidence, limited coverage, and review evidence", () => {
  const result = getRiskConclusionAndReviewerGuidance({
    riskScore: 62,
    riskCategory: "moderate",
    dataQuality: {
      confidenceScore: 11,
      confidenceLevel: "low",
      financialCoveragePercent: 29,
      missingFinancialMovieCount: 3,
      conflictingFinancialMovieCount: 2,
      currencyAssumption: "INR — project assumption; source currency not explicitly documented",
    },
    tmdbData: {
      people: [{
        films: [{
          id: 1,
          financialData: {
            boxOfficeCollections: [{
              value: 10,
              verificationStatus: "unverified",
            }],
          },
        }],
      }],
    },
  }, {
    release: { dateCertainty: "tentative" },
    reviewFlags: [{ code: "tentative_release_date" }],
  });

  assert.match(result.conclusion, /moderate indicative risk score \(62\/100\)/);
  assert.match(result.conclusion, /Evidence confidence is low \(11%\)/);
  assert.match(result.conclusion, /financial coverage is 29% \(limited\)/);
  assert.match(result.conclusion, /missing for 3 historical movie/);
  assert.match(result.conclusion, /1 historical movie.*remains unverified/);
  assert.match(result.conclusion, /2 unresolved financial conflict/);
  assert.match(result.conclusion, /proposed release date is tentative/);
  assert.ok(result.reviewerActions.some((action) => /Investigate financial conflicts/.test(action)));
  assert.ok(result.reviewerActions.some((action) => /Request or verify missing/.test(action)));
  assert.ok(result.reviewerActions.some((action) => /Confirm the tentative release date/.test(action)));
  assert.ok(result.reviewerActions.some((action) => /Review source currency/.test(action)));
});

test("insufficient-data risk conclusion does not describe an unassessed risk category", () => {
  const result = getRiskConclusionAndReviewerGuidance({
    assessmentStatus: "INSUFFICIENT_DATA",
    riskScore: null,
    riskCategory: null,
    dataQuality: {
      confidenceScore: 0,
      confidenceLevel: "low",
      financialCoveragePercent: 0,
      historicalMoviesRetrieved: 0,
      moviesWithUsableFinancialData: 0,
    },
    factorBreakdown: [{ key: "directorHistory", available: false }],
    tmdbData: { people: [] },
  }, {
    reviewFlags: [],
  });

  assert.match(result.conclusion, /Insufficient Data — Risk Not Assessed/);
  assert.match(result.conclusion, /Risk score is not available/);
  assert.doesNotMatch(result.conclusion, /indicative risk score \(unavailable\/100\)/);
  assert.ok(result.reviewerActions.some((action) => /Confirm relevant TMDB identities/.test(action)));

  const app = readFileSync(new URL("../../frontend/src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /riskAnalysis\s*&&\s*riskAssessed\s*&&\s*riskAnalysis\.riskCategory\s*&&\s*\(\s*<span className=\{`risk-category-badge/);
  assert.match(app, /Insufficient Data — Risk Not Assessed/);
  assert.match(app, /<strong>Not available<\/strong>/);
});

test("risk conclusion reflects high confidence and does not invent missing or conflicting evidence", () => {
  const result = getRiskConclusionAndReviewerGuidance({
    riskScore: 24,
    riskCategory: "low",
    dataQuality: {
      confidenceScore: 92,
      confidenceLevel: "high",
      financialCoveragePercent: 88,
      missingFinancialMovieCount: 0,
      conflictingFinancialMovieCount: 0,
    },
    tmdbData: { people: [] },
    datasetFinancialAnalysis: {
      performanceComparisons: [],
    },
  }, {
    release: { dateCertainty: "confirmed" },
    reviewFlags: [],
  });

  assert.match(result.conclusion, /low indicative risk score \(24\/100\)/);
  assert.match(result.conclusion, /Evidence confidence is high \(92%\)/);
  assert.match(result.conclusion, /financial coverage is 88%/);
  assert.doesNotMatch(result.conclusion, /missing|unverified|conflict|tentative/i);
  assert.equal(result.reviewerActions.length, 1);
  assert.match(result.reviewerActions[0], /Review the available evidence/);
});

test("missing and conflicting evidence generates separate reviewer guidance", () => {
  const result = getRiskConclusionAndReviewerGuidance({
    riskScore: 50,
    riskCategory: "moderate",
    dataQuality: {
      confidenceScore: 0,
      confidenceLevel: "low",
      financialCoveragePercent: 0,
      missingFinancialMovieCount: 2,
      conflictingFinancialMovieCount: 1,
    },
    tmdbData: { people: [] },
  }, {
    release: { dateCertainty: "confirmed" },
  });

  assert.match(result.conclusion, /missing for 2 historical movie/);
  assert.match(result.conclusion, /1 unresolved financial conflict/);
  assert.ok(result.reviewerActions.some((action) => /Investigate financial conflicts/.test(action)));
  assert.ok(result.reviewerActions.some((action) => /Request or verify missing/.test(action)));
  assert.equal(result.reviewerActions.some((action) => /Confirm the tentative release date/.test(action)), false);
});

test("reviewer note appears above the semantic horizontally scrollable table", () => {
  const app = readFileSync(new URL("../../frontend/src/App.jsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../../frontend/src/styles.css", import.meta.url), "utf8");
  const noteIndex = app.indexOf(
    "Historical financial data availability varies by movie. Missing values are excluded from calculations and are not treated as zero. Source verification and risk-score contribution are reported separately. Where metric-level scoring attribution is unavailable, no contribution is inferred.",
  );
  const tableIndex = app.indexOf('<table className="risk-history-table">');
  const tableEndIndex = app.indexOf("</table>", tableIndex);

  assert.ok(noteIndex >= 0);
  assert.ok(tableIndex > noteIndex);
  assert.ok(tableEndIndex > tableIndex);
  assert.doesNotMatch(app.slice(tableIndex, tableEndIndex), /—/);
  assert.equal(formatReportedAmount(null), "Not available");
  assert.match(app, /Attribution unavailable/);
  assert.match(app, /Not available/);
  assert.match(app, /<th scope="col">Production budget<\/th>/);
  assert.match(app, /<div\s+className="risk-history-table-scroll"/);
  assert.match(styles, /\.risk-history-table-scroll\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(styles, /\.risk-history-table\s*\{[^}]*min-width:\s*1180px/s);
  const summaryIndex = app.indexOf('className="risk-summary-card"');
  const conclusionIndex = app.indexOf('className="portal-record-card risk-conclusion-card"');
  const flagsIndex = app.indexOf('className="portal-record-card risk-flags-card"');
  assert.ok(conclusionIndex > summaryIndex);
  assert.ok(flagsIndex > conclusionIndex);
  assert.match(app, /Risk Conclusion &amp; Reviewer Guidance/);
});
