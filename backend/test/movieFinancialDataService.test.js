import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeHistoricalDatasetFinancials,
  buildHistoricalFinancialData,
  createMovieFinancialDataIndex,
  createMovieFinancialDataService,
  getHistoricalMovieFinancialComparisons,
  movieFinancialConfigFromEnvironment,
  normalizeMovieTitle,
} from "../src/movieFinancialDataService.js";

test("normalizes title punctuation and filters available language and industry metadata", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [{
      Title: "Kantara: A Legend",
      Year: "2022",
      Budget: "16,00,00,000",
      "India Gross": "180,00,00,000",
      "Worldwide Gross_scraped": "200,00,00,000",
    }],
    workbookRows: [{
      Movie_Name: "Kantara - A Legend",
      Year: 2022,
      Language: "Kannada",
      Industry: "Sandalwood",
      Budget_Cr: 16,
      Collection_India_Cr: 180,
      Collection_Overseas_Cr: 20,
      Collection_Worldwide_Cr: 200,
    }],
  });

  assert.equal(normalizeMovieTitle("Kantara: A Legend"), "kantara a legend");
  const matching = index.lookup({
    title: "Kantara A Legend",
    releaseYear: "2022",
    language: "kn",
    industry: "Sandalwood",
  });
  assert.equal(matching.status, "matched");
  assert.equal(matching.matchedRecordCount, 2);
  assert.deepEqual(matching.records.map(({ source }) => source.sourceId), [
    "cinelytics-bollywood",
    "pan-india-cinema",
  ]);
  assert.equal(matching.records[0].language, null);
  assert.equal(matching.records[1].language, "Kannada");

  const mismatched = index.lookup({
    title: "Kantara A Legend",
    releaseYear: 2022,
    language: "Hindi",
    industry: "Bollywood",
  });
  assert.equal(mismatched.status, "matched");
  assert.equal(mismatched.matchedRecordCount, 1);
  assert.equal(mismatched.records[0].source.sourceId, "cinelytics-bollywood");
  assert.ok(mismatched.warnings.some((warning) => warning.includes("does not provide a language")));
});

test("keeps duplicate source records and conflicting amounts separate", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [
      {
        Title: "Example Film",
        Year: "2020",
        Budget: "1,00,00,000",
        "India Gross": "2,00,00,000",
        "Worldwide Gross_scraped": "3,00,00,000",
      },
      {
        Title: "Example Film!",
        Year: "2020",
        Budget: "1,25,00,000",
        "India Gross": "2,10,00,000",
        "Worldwide Gross_scraped": "3,10,00,000",
      },
    ],
    workbookRows: [{
      Movie_Name: "Example Film",
      Year: 2020,
      Language: "Hindi",
      Industry: "Bollywood",
      Budget_Cr: 10,
      Collection_India_Cr: 20,
      Collection_Overseas_Cr: 5,
      Collection_Worldwide_Cr: 25,
    }],
  });
  const lookup = index.lookup({
    title: "Example Film",
    releaseYear: 2020,
    language: "hi",
  });
  const financialData = buildHistoricalFinancialData(
    { budget: null, revenue: null },
    lookup,
  );

  assert.equal(lookup.matchedRecordCount, 3);
  assert.equal(financialData.budget.fallbackStatus, "multiple_candidates");
  assert.equal(financialData.budget.fallbackCandidates.length, 3);
  assert.deepEqual(
    financialData.budget.fallbackCandidates.map(({ value, sourceId }) => [value, sourceId]),
    [
      [10000000, "cinelytics-bollywood"],
      [12500000, "cinelytics-bollywood"],
      [10, "pan-india-cinema"],
    ],
  );
  assert.equal(financialData.boxOfficeCollections.length, 7);
  assert.ok(lookup.warnings.some((warning) => warning.includes("Multiple source records")));
});

test("uses source-reported values as fallback only when TMDB budget is missing", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [{
      Title: "Fallback Film",
      Year: "2021",
      Budget: "5,00,00,000",
      "India Gross": "10,00,00,000",
      "Worldwide Gross_scraped": "12,00,00,000",
    }],
  });
  const lookup = index.lookup({ title: "Fallback Film", releaseYear: 2021 });
  const tmdbPrimary = buildHistoricalFinancialData(
    { budget: 75, revenue: 150 },
    lookup,
  );
  assert.equal(tmdbPrimary.budget.tmdb.value, 75);
  assert.equal(tmdbPrimary.budget.fallbackStatus, "tmdb_primary");
  assert.deepEqual(tmdbPrimary.budget.fallbackCandidates, []);
  assert.equal(tmdbPrimary.budget.datasetCandidates.length, 1);
  assert.equal(tmdbPrimary.revenue.value, 150);
  assert.equal(tmdbPrimary.boxOfficeCollections.length, 2);

  const datasetFallback = buildHistoricalFinancialData(
    { budget: null, revenue: null },
    lookup,
  );
  assert.equal(datasetFallback.budget.fallbackStatus, "dataset_fallback");
  assert.equal(datasetFallback.budget.fallbackCandidates[0].value, 50000000);
  assert.equal(datasetFallback.budget.fallbackCandidates[0].currency, null);
  assert.equal(datasetFallback.budget.fallbackCandidates[0].verificationStatus, "unverified");
});

test("treats missing markers and zero values as unavailable rather than financial values", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [{
      Title: "Missing Values Film",
      Year: "2020",
      Budget: "--",
      "India Gross": "0.0",
      "Worldwide Gross_scraped": "",
    }],
    workbookRows: [{
      Movie_Name: "Missing Values Film",
      Year: 2020,
      Language: "Hindi",
      Industry: "Bollywood",
      Budget_Cr: 0,
      Collection_India_Cr: null,
      Collection_Overseas_Cr: 0,
      Collection_Worldwide_Cr: 0,
    }],
  });
  const lookup = index.lookup({ title: "Missing Values Film", releaseYear: 2020 });
  const financialData = buildHistoricalFinancialData(
    { budget: 0, revenue: 0 },
    lookup,
  );

  assert.equal(financialData.budget.fallbackStatus, "unavailable");
  assert.deepEqual(financialData.budget.fallbackCandidates, []);
  assert.equal(financialData.revenue, null);
  assert.deepEqual(financialData.boxOfficeCollections, []);
});

test("normalizes dataset values to INR with explicit configurable assumptions", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [{
      Title: "Unit Film",
      Year: 2020,
      Budget: "100000000",
      "India Gross": "200000000",
      "Worldwide Gross_scraped": "300000000",
    }],
    workbookRows: [{
      Movie_Name: "Workbook Unit Film",
      Year: 2020,
      Language: "Hindi",
      Industry: "Bollywood",
      Budget_Cr: 10,
      Collection_India_Cr: 20,
      Collection_Overseas_Cr: 5,
      Collection_Worldwide_Cr: 25,
    }],
  });
  const csvLookup = index.lookup({ title: "Unit Film", releaseYear: 2020 });
  const workbookLookup = index.lookup({
    title: "Workbook Unit Film",
    releaseYear: 2020,
  });
  const csvFinancials = buildHistoricalFinancialData(
    { budget: null, revenue: null },
    csvLookup,
  );
  const workbookFinancials = buildHistoricalFinancialData(
    { budget: null, revenue: null },
    workbookLookup,
  );

  assert.equal(
    csvFinancials.datasetRecords[0].metrics.budget.normalizedINR,
    100000000,
  );
  assert.equal(
    csvFinancials.datasetRecords[0].metrics.budget.currencyStatus,
    "INR — project assumption; source currency not explicitly documented",
  );
  assert.equal(
    workbookFinancials.datasetRecords[0].metrics.budget.normalizedINR,
    100000000,
  );
  assert.equal(
    workbookFinancials.datasetRecords[0].metrics.budget.conversionSource,
    "CineShield academic project assumption",
  );
  assert.equal(
    movieFinancialConfigFromEnvironment({}).datasetCurrencyAssumption,
    "INR — project assumption; source currency not explicitly documented",
  );
  assert.equal(
    movieFinancialConfigFromEnvironment({
      CINESHIELD_DATASET_CURRENCY: "EUR",
      CINESHIELD_DATASET_CURRENCY_TO_INR_RATE: "90",
    }).datasetCurrencyToINRRate,
    90,
  );
  assert.throws(
    () => movieFinancialConfigFromEnvironment({
      CINESHIELD_TMDB_TO_INR_RATE: "80",
    }),
    /CINESHIELD_TMDB_CURRENCY is required/,
  );
});

test("keeps TMDB amounts out of INR calculations until currency and gross metric are configured", () => {
  const index = createMovieFinancialDataIndex();
  const lookup = index.lookup({ title: "TMDB Only", releaseYear: 2020 });
  const movie = {
    id: 700,
    title: "TMDB Only",
    releaseDate: "2020-01-01",
    financialData: buildHistoricalFinancialData(
      { budget: 100, revenue: 250 },
      lookup,
    ),
  };
  assert.deepEqual(getHistoricalMovieFinancialComparisons(movie), []);
  assert.equal(movie.financialData.tmdbFinancialEvidence.budget.normalizedINR, null);
  assert.equal(movie.financialData.tmdbFinancialEvidence.gross, null);

  const configuredIndex = createMovieFinancialDataIndex({
    financialConfig: {
      tmdbCurrency: "USD",
      tmdbToINRRate: 80,
      tmdbConversionDate: "2026-11-03",
      tmdbConversionSource: "Configured reference rate",
      tmdbRevenueMetric: "worldwideGross",
    },
  });
  const configuredLookup = configuredIndex.lookup({
    title: "TMDB Only",
    releaseYear: 2020,
  });
  const configuredMovie = {
    ...movie,
    financialData: buildHistoricalFinancialData(
      { budget: 100, revenue: 250 },
      configuredLookup,
      configuredLookup.financialConfig,
    ),
  };
  const [comparison] = getHistoricalMovieFinancialComparisons(configuredMovie);
  assert.equal(comparison.grossToBudgetRatio, 2.5);
  assert.equal(comparison.currency, "INR");
  assert.equal(comparison.conversionRate, 80);
  assert.equal(comparison.conversionDate, "2026-11-03");
  assert.equal(comparison.conversionSource, "Configured reference rate");
});

test("matches exact original-title aliases without fuzzy title matching", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [{
      Title: "Alternate Movie Title",
      Year: 2020,
      Budget: "100",
      "India Gross": "200",
      "Worldwide Gross_scraped": "300",
    }],
  });
  assert.equal(index.lookup({
    title: "Wrong Title",
    originalTitle: "Alternate Movie Title",
    releaseYear: 2020,
  }).status, "matched");
  assert.equal(index.lookup({
    title: "Alternate",
    releaseYear: 2020,
  }).status, "no_match");
});

test("enriches the confirmed CSV regressions and keeps their dataset metrics source-native", async () => {
  const service = createMovieFinancialDataService();
  const expectedRecords = [
    {
      title: "Bhool Bhulaiyaa 3",
      year: 2024,
      budget: 1500000000,
      indiaGross: 3113500000,
      worldwideGross: 4003500000,
    },
    {
      title: "Fukrey 3",
      year: 2023,
      budget: 400000000,
      indiaGross: 1132500000,
      worldwideGross: 1277500000,
    },
    {
      title: "Fukrey Returns",
      year: 2017,
      budget: 290000000,
      indiaGross: 1000900000,
      worldwideGross: 1122805000,
    },
  ];

  for (const expected of expectedRecords) {
    const lookup = await service.lookup({
      title: expected.title,
      releaseYear: expected.year,
      language: "Hindi",
    });
    const financialData = buildHistoricalFinancialData(
      { budget: null, revenue: null },
      lookup,
    );
    assert.equal(lookup.status, "matched", expected.title);
    assert.equal(financialData.datasetRecords.length, 1, expected.title);
    const [record] = financialData.datasetRecords;
    assert.equal(record.sourceId, "cinelytics-bollywood");
    assert.equal(record.metrics.budget.value, expected.budget);
    assert.equal(record.metrics.indiaGross.value, expected.indiaGross);
    assert.equal(record.metrics.worldwideGross.value, expected.worldwideGross);
    assert.equal(record.metrics.budget.currency, null);
    assert.equal(record.metrics.budget.verificationStatus, "unverified");
  }
});

test("summarizes enriched historical financial evidence and reports missing or conflicting data", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [
      {
        Title: "Conflict Film",
        Year: 2020,
        Budget: "100",
        "India Gross": "200",
        "Worldwide Gross_scraped": "300",
      },
      {
        Title: "Conflict Film",
        Year: 2020,
        Budget: "110",
        "India Gross": "220",
        "Worldwide Gross_scraped": "330",
      },
    ],
  });
  const matching = index.lookup({ title: "Conflict Film", releaseYear: 2020 });
  const missing = buildHistoricalFinancialData(
    { budget: null, revenue: null },
    index.lookup({ title: "No Dataset Film", releaseYear: 2020 }),
  );
  const conflict = buildHistoricalFinancialData(
    { budget: null, revenue: null },
    matching,
  );
  const analysis = analyzeHistoricalDatasetFinancials({
    people: [{
      films: [
        {
          id: 1,
          title: "Conflict Film",
          releaseDate: "2020-01-01",
          budget: null,
          revenue: null,
          financialData: conflict,
        },
        {
          id: 2,
          title: "No Dataset Film",
          releaseDate: "2020-01-01",
          budget: null,
          revenue: null,
          financialData: missing,
        },
      ],
    }],
  });

  assert.equal(analysis.historicalMoviesRetrieved, 2);
  assert.equal(analysis.historicalMoviesEnriched, 1);
  assert.equal(analysis.datasetRecordCount, 2);
  assert.equal(analysis.moviesWithUnavailableFinancialData, 2);
  assert.equal(analysis.moviesWithConflictingFinancialData, 1);
  assert.equal(analysis.datasetPerformanceComparisonCount, 0);
  assert.equal(analysis.usedInRiskScore, false);
  assert.equal(conflict.hasConflicts, true);
  assert.ok(analysis.performanceComparisons.every(({ verificationStatus }) =>
    verificationStatus === "unverified",
  ));
});

test("historical financial counts and comparisons exclude movies after the configured cutoff", () => {
  const index = createMovieFinancialDataIndex({
    csvRows: [
      {
        Title: "Eligible Film",
        Year: 2025,
        Budget: "100000000",
        "India Gross": "200000000",
        "Worldwide Gross_scraped": "300000000",
      },
      {
        Title: "Excluded Film",
        Year: 2026,
        Budget: "100000000",
        "India Gross": "300000000",
        "Worldwide Gross_scraped": "400000000",
      },
    ],
  });
  const makeMovie = (id, title, year) => {
    const movie = {
      id,
      title,
      releaseDate: `${year}-01-01`,
      budget: null,
      revenue: null,
    };
    movie.financialData = buildHistoricalFinancialData(
      movie,
      index.lookup({ title, releaseYear: year }),
    );
    return movie;
  };
  const eligible = makeMovie(2025, "Eligible Film", 2025);
  const excluded = makeMovie(2026, "Excluded Film", 2026);
  const analysis = analyzeHistoricalDatasetFinancials({
    people: [{ films: [eligible, excluded] }],
    comparableFilms: [excluded],
    productionCompany: { films: [excluded] },
  });

  assert.equal(analysis.historicalMoviesRetrieved, 1);
  assert.equal(analysis.historicalMoviesEnriched, 1);
  assert.equal(analysis.datasetRecordCount, 1);
  assert.equal(analysis.moviesWithUnavailableFinancialData, 0);
  assert.equal(analysis.datasetPerformanceComparisonCount, 2);
  assert.ok(analysis.performanceComparisons.every(({ movieId }) => movieId === 2025));
  assert.ok(analysis.performanceComparisons.every(({ releaseYear }) => releaseYear === "2025"));
});

test("loads the supplied datasets and reports an unavailable source explicitly", async () => {
  const realData = createMovieFinancialDataService();
  const kantara = await realData.lookup({
    title: "Kantara",
    releaseYear: 2022,
    language: "Kannada",
  });
  assert.equal(kantara.status, "matched");
  assert.ok(kantara.records.length > 0);
  assert.ok(kantara.sourceAvailability.some(({ sourceId, status }) =>
    sourceId === "pan-india-cinema" && status === "available",
  ));
  assert.ok(kantara.sourceAvailability.some(({ sourceId, status }) =>
    sourceId === "cinelytics-bollywood" && status === "available",
  ));

  const partialData = createMovieFinancialDataService({
    csvPath: "csv-fixture",
    workbookPath: "missing-workbook",
    async readFileImpl(path) {
      if (path === "csv-fixture") {
        return Buffer.from(
          "Title,Year,Budget,India Gross,Worldwide Gross_scraped\nMissing Fixture,2020,--,,\n",
        );
      }
      throw Object.assign(new Error("not found"), { code: "ENOENT" });
    },
  });
  const partialLookup = await partialData.lookup({
    title: "Missing Fixture",
    releaseYear: 2020,
  });
  assert.equal(partialLookup.status, "matched");
  assert.ok(partialLookup.warnings.some((warning) => warning.includes("could not be loaded")));
  assert.deepEqual(
    partialLookup.sourceAvailability.map(({ status }) => status),
    ["available", "unavailable"],
  );
});
