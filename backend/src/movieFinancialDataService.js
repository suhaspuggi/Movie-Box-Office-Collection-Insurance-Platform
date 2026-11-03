import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "@e965/xlsx";
import {
  getHistoricalCutoffYear,
  isEligibleHistoricalMovie,
} from "./historicalMovieEligibility.js";

const dataDirectory = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const csvFileName = "Dataset_with_Verdict.csv";
const workbookFileName = "Cinema_PowerBI_Ready.xlsx";
const csvSource = {
  sourceId: "cinelytics-bollywood",
  name: "Cinelytics Bollywood CSV",
  file: csvFileName,
};
const workbookSource = {
  sourceId: "pan-india-cinema",
  name: "Pan-India Cinema workbook",
  file: workbookFileName,
};
const languageAliases = Object.freeze({
  as: "assamese",
  bn: "bengali",
  en: "english",
  gu: "gujarati",
  hi: "hindi",
  kn: "kannada",
  ml: "malayalam",
  mr: "marathi",
  or: "odia",
  pa: "punjabi",
  ta: "tamil",
  te: "telugu",
  ur: "urdu",
});
const csvRequiredColumns = ["Title", "Year", "Budget", "India Gross", "Worldwide Gross_scraped"];
const workbookRequiredColumns = [
  "Movie_Name",
  "Year",
  "Language",
  "Industry",
  "Budget_Cr",
  "Collection_India_Cr",
  "Collection_Overseas_Cr",
  "Collection_Worldwide_Cr",
];

const DEFAULT_MOVIE_FINANCIAL_CONFIG = Object.freeze({
  datasetCurrency: "INR",
  datasetCurrencyAssumption:
    "INR — project assumption; source currency not explicitly documented",
  datasetCurrencyVerified: false,
  datasetCurrencyToINRRate: null,
  csvAmountMultiplier: 1,
  workbookCroreMultiplier: 10000000,
  tmdbCurrency: null,
  tmdbToINRRate: null,
  tmdbConversionDate: null,
  tmdbConversionSource: null,
  tmdbRevenueMetric: null,
});

class DatasetFormatError extends Error {}

function resolveFinancialConfig(config = {}) {
  return { ...DEFAULT_MOVIE_FINANCIAL_CONFIG, ...config };
}

function optionalPositiveNumber(env, key, fallback) {
  const raw = env[key];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${key} must be a positive finite number.`);
  }
  return value;
}

export function movieFinancialConfigFromEnvironment(env = process.env) {
  const datasetCurrency =
    env.CINESHIELD_DATASET_CURRENCY?.trim().toUpperCase() || "INR";
  const datasetCurrencyVerified = env.CINESHIELD_DATASET_CURRENCY_VERIFIED === "true";
  const config = resolveFinancialConfig({
    datasetCurrency,
    datasetCurrencyAssumption:
      env.CINESHIELD_DATASET_CURRENCY_STATUS?.trim() ||
      (datasetCurrency === "INR" && !datasetCurrencyVerified
        ? DEFAULT_MOVIE_FINANCIAL_CONFIG.datasetCurrencyAssumption
        : `${datasetCurrency} — configured project currency; verify against source documentation`),
    datasetCurrencyVerified,
    csvAmountMultiplier: optionalPositiveNumber(
      env,
      "CINESHIELD_CSV_AMOUNT_MULTIPLIER",
      DEFAULT_MOVIE_FINANCIAL_CONFIG.csvAmountMultiplier,
    ),
    workbookCroreMultiplier: optionalPositiveNumber(
      env,
      "CINESHIELD_WORKBOOK_CRORE_MULTIPLIER",
      DEFAULT_MOVIE_FINANCIAL_CONFIG.workbookCroreMultiplier,
    ),
    datasetCurrencyToINRRate: optionalPositiveNumber(
      env,
      "CINESHIELD_DATASET_CURRENCY_TO_INR_RATE",
      null,
    ),
    tmdbCurrency: env.CINESHIELD_TMDB_CURRENCY?.trim().toUpperCase() || null,
    tmdbToINRRate: optionalPositiveNumber(
      env,
      "CINESHIELD_TMDB_TO_INR_RATE",
      null,
    ),
    tmdbConversionDate: env.CINESHIELD_TMDB_CONVERSION_DATE?.trim() || null,
    tmdbConversionSource: env.CINESHIELD_TMDB_CONVERSION_SOURCE?.trim() || null,
    tmdbRevenueMetric: env.CINESHIELD_TMDB_REVENUE_METRIC?.trim() || null,
  });
  if (config.tmdbToINRRate && !config.tmdbCurrency) {
    throw new TypeError("CINESHIELD_TMDB_CURRENCY is required with a TMDB INR rate.");
  }
  if (
    config.tmdbRevenueMetric !== null &&
    !["indiaGross", "overseasGross", "worldwideGross"].includes(config.tmdbRevenueMetric)
  ) {
    throw new TypeError("CINESHIELD_TMDB_REVENUE_METRIC must be an explicitly verified gross metric.");
  }
  return config;
}

function normalizeText(value) {
  return typeof value === "string"
    ? value
        .normalize("NFKD")
        .replace(/\p{Diacritic}/gu, "")
        .toLocaleLowerCase()
        .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
        .trim()
        .replace(/\s+/g, " ")
    : "";
}

export function normalizeMovieTitle(value) {
  return normalizeText(value);
}

function normalizeYear(value) {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
  return Number.isInteger(parsed) && parsed >= 1888 && parsed <= 2200
    ? parsed
    : null;
}

function normalizeLanguage(value) {
  const normalized = normalizeText(value);
  if (!normalized) return "";
  if (languageAliases[normalized]) return languageAliases[normalized];
  return Object.entries(languageAliases).find(([, language]) => language === normalized)?.[1] ??
    normalized;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotes) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        inQuotes = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (inQuotes) throw new DatasetFormatError("CSV contains an unterminated quoted field.");
  if (field.length || row.length) {
    row.push(field);
    if (row.some((value) => value.trim())) rows.push(row);
  }
  if (rows.length === 0) throw new DatasetFormatError("CSV contains no records.");

  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  if (headers.some((header) => !header) || new Set(headers).size !== headers.length) {
    throw new DatasetFormatError("CSV headers are empty or duplicated.");
  }
  for (const required of csvRequiredColumns) {
    if (!headers.includes(required)) {
      throw new DatasetFormatError(`CSV is missing the required ${required} column.`);
    }
  }
  return rows.slice(1).map((values) =>
    Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])),
  );
}

function parsePositiveAmount(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const normalized = String(value).trim();
  if (!normalized || /^(?:--?|\u2014|n\/?a|null|none)$/i.test(normalized)) return null;
  const amount = typeof value === "number"
    ? value
    : Number(normalized.replace(/,/g, "").replace(/^\u20b9\s*/, ""));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function metric(value, source, sourceField, unit, financialConfig) {
  const amount = parsePositiveAmount(value);
  if (amount === null) return null;
  const currency = financialConfig.datasetCurrency;
  const assumedINR = currency === "INR" && !financialConfig.datasetCurrencyVerified;
  const exchangeRate =
    currency === "INR"
      ? 1
      : Number.isFinite(financialConfig.datasetCurrencyToINRRate) &&
          financialConfig.datasetCurrencyToINRRate > 0
        ? financialConfig.datasetCurrencyToINRRate
        : null;
  const sourceUnitMultiplier =
    source.sourceId === "pan-india-cinema"
      ? financialConfig.workbookCroreMultiplier
      : financialConfig.csvAmountMultiplier;
  const normalizedINR =
    exchangeRate === null ? null : amount * sourceUnitMultiplier * exchangeRate;
  return {
    value: amount,
    originalValue: amount,
    originalUnit: unit,
    metric: sourceField,
    source: source.name,
    sourceId: source.sourceId,
    sourceFile: source.file,
    unit,
    currency: null,
    assumedCurrency: currency,
    currencyStatus: assumedINR
      ? financialConfig.datasetCurrencyAssumption
      : currency === "INR"
        ? "INR — source-documented currency"
        : exchangeRate === null
          ? "currency unknown; excluded from INR calculations"
          : "converted using configured dataset exchange rate",
    normalizedINR:
      Number.isFinite(normalizedINR) && normalizedINR > 0
        ? normalizedINR
        : null,
    conversionRate: exchangeRate,
    conversionDate: null,
    conversionSource: assumedINR
      ? "CineShield academic project assumption"
      : exchangeRate === null
        ? null
        : "Configured dataset currency conversion",
    verificationStatus: "unverified",
  };
}

function csvRecord(row, rowNumber, financialConfig) {
  const year = normalizeYear(row.Year);
  const title = typeof row.Title === "string" ? row.Title.trim() : "";
  if (!title || year === null) return null;
  return {
    source: csvSource,
    rowNumber,
    title,
    year,
    language: null,
    industry: null,
    industryScope: "Bollywood (dataset scope; not a per-row column)",
    metrics: {
      budget: metric(row.Budget, csvSource, "Budget", "source-native amount; unit unspecified", financialConfig),
      indiaGross: metric(row["India Gross"], csvSource, "India Gross", "source-native amount; unit unspecified", financialConfig),
      worldwideGross: metric(
        row["Worldwide Gross_scraped"],
        csvSource,
        "Worldwide Gross_scraped",
        "source-native amount; unit unspecified",
        financialConfig,
      ),
    },
  };
}

function workbookRecord(row, rowNumber, financialConfig) {
  const year = normalizeYear(row.Year);
  const title = typeof row.Movie_Name === "string" ? row.Movie_Name.trim() : "";
  if (!title || year === null) return null;
  return {
    source: workbookSource,
    rowNumber,
    title,
    year,
    language: typeof row.Language === "string" ? row.Language.trim() : "",
    industry: typeof row.Industry === "string" ? row.Industry.trim() : "",
    industryScope: "record field",
    metrics: {
      budget: metric(row.Budget_Cr, workbookSource, "Budget_Cr", "crore; currency unspecified", financialConfig),
      indiaGross: metric(
        row.Collection_India_Cr,
        workbookSource,
        "Collection_India_Cr",
        "crore; currency unspecified",
        financialConfig,
      ),
      overseasGross: metric(
        row.Collection_Overseas_Cr,
        workbookSource,
        "Collection_Overseas_Cr",
        "crore; currency unspecified",
        financialConfig,
      ),
      worldwideGross: metric(
        row.Collection_Worldwide_Cr,
        workbookSource,
        "Collection_Worldwide_Cr",
        "crore; currency unspecified",
        financialConfig,
      ),
    },
  };
}

function makeSourceRecord(source, rowNumber, title, year, language, industry, metrics) {
  return {
    source,
    rowNumber,
    title,
    year,
    language,
    industry,
    metrics,
  };
}

function createIndex(records, sourceAvailability, financialConfig) {
  const byTitleYear = new Map();
  for (const record of records) {
    const key = `${normalizeMovieTitle(record.title)}|${record.year}`;
    const entries = byTitleYear.get(key) ?? [];
    entries.push(record);
    byTitleYear.set(key, entries);
  }
  return {
    lookup({ title, originalTitle, alternateTitles = [], releaseYear, language, industry } = {}) {
      const titleCandidates = [title, originalTitle, ...alternateTitles]
        .map(normalizeMovieTitle)
        .filter(Boolean);
      const year = normalizeYear(releaseYear);
      if (!titleCandidates.length || year === null) {
        return {
          status: "invalid_query",
          matchedRecordCount: 0,
          records: [],
          sourceAvailability,
          financialConfig,
          warnings: ["A valid title and release year are required for dataset matching."],
        };
      }

      const possibleRecords = [
        ...new Map(
          titleCandidates.flatMap((normalizedTitle) =>
            (byTitleYear.get(`${normalizedTitle}|${year}`) ?? []).map((record) => [
              `${record.source.sourceId}|${record.rowNumber}`,
              record,
            ]),
          ),
        ).values(),
      ];
      const targetLanguage = normalizeLanguage(language);
      const targetIndustry = normalizeText(industry);
      const recordsMatchingContext = possibleRecords.filter((record) => {
        const recordLanguage = normalizeLanguage(record.language);
        const recordIndustry = normalizeText(record.industry);
        return !(
          (targetLanguage && recordLanguage && targetLanguage !== recordLanguage) ||
          (targetIndustry && recordIndustry && targetIndustry !== recordIndustry)
        );
      });
      const warnings = [];
      if (possibleRecords.length > recordsMatchingContext.length) {
        warnings.push("Some title/year records were excluded because their language or industry did not match.");
      }
      if (recordsMatchingContext.some((record) => !record.language)) {
        warnings.push("At least one matching source record does not provide a language.");
      }
      if (recordsMatchingContext.length > 1) {
        warnings.push("Multiple source records match; financial values are kept separate for reviewer comparison.");
      }
      if (sourceAvailability.some(({ status }) => status !== "available")) {
        warnings.push("One or more financial datasets could not be loaded; available source data may be incomplete.");
      }
      const status = recordsMatchingContext.length
        ? "matched"
        : possibleRecords.length
          ? "context_mismatch"
          : sourceAvailability.every(({ status: sourceStatus }) => sourceStatus !== "available")
            ? "unavailable"
            : "no_match";
      return {
        status,
        matchedRecordCount: recordsMatchingContext.length,
        records: recordsMatchingContext,
        sourceAvailability,
        financialConfig,
        warnings,
      };
    },
  };
}

export function createMovieFinancialDataIndex({
  csvRows = [],
  workbookRows = [],
  financialConfig = DEFAULT_MOVIE_FINANCIAL_CONFIG,
  sourceAvailability = [
    { ...csvSource, status: "available", recordCount: csvRows.length },
    { ...workbookSource, status: "available", recordCount: workbookRows.length },
  ],
} = {}) {
  const resolvedConfig = resolveFinancialConfig(financialConfig);
  const records = [
    ...csvRows.map((row, index) => csvRecord(row, index + 2, resolvedConfig)).filter(Boolean),
    ...workbookRows.map((row, index) => workbookRecord(row, index + 2, resolvedConfig)).filter(Boolean),
  ];
  return createIndex(records, sourceAvailability, resolvedConfig);
}

function unavailableFinancialData(status, sourceAvailability, message) {
  return {
    status,
    matchedRecordCount: 0,
    records: [],
    sourceAvailability,
    warnings: [message],
    budget: {
      tmdb: null,
      datasetCandidates: [],
      fallbackCandidates: [],
      fallbackStatus: "unavailable",
    },
    revenue: null,
    boxOfficeCollections: [],
    datasetRecords: [],
    hasConflicts: false,
  };
}

function normalizeTmdbMetric(value, metricName, config) {
  const amount = parsePositiveAmount(value);
  if (amount === null) return null;
  const currency = config.tmdbCurrency;
  const conversionRate =
    currency === "INR"
      ? 1
      : Number.isFinite(config.tmdbToINRRate) && config.tmdbToINRRate > 0
        ? config.tmdbToINRRate
        : null;
  return {
    value: amount,
    originalValue: amount,
    originalUnit: "TMDB-reported amount; unit unspecified",
    metric: metricName,
    source: "TMDB",
    sourceId: "tmdb",
    sourceFile: null,
    unit: "unknown",
    currency: currency ?? null,
    currencyStatus:
      conversionRate === null
        ? "currency unknown; excluded from INR calculations"
        : currency === "INR"
          ? "INR — explicitly configured"
          : "converted using configured TMDB exchange rate",
    normalizedINR: conversionRate === null ? null : amount * conversionRate,
    conversionRate,
    conversionDate: config.tmdbConversionDate ?? null,
    conversionSource: config.tmdbConversionSource ?? null,
    verificationStatus: "unverified",
  };
}

export function buildHistoricalFinancialData(
  tmdbMovie,
  lookup,
  financialConfig = DEFAULT_MOVIE_FINANCIAL_CONFIG,
) {
  const tmdbBudget = normalizeTmdbMetric(
    tmdbMovie.budget,
    "TMDB-reported production budget",
    financialConfig,
  );
  const revenue = normalizeTmdbMetric(
    tmdbMovie.revenue,
    "TMDB-reported revenue; type unspecified",
    financialConfig,
  );
  const tmdbRevenueMetric = financialConfig.tmdbRevenueMetric;
  const tmdbFinancialEvidence = {
    budget: tmdbBudget,
    gross:
      ["indiaGross", "overseasGross", "worldwideGross"].includes(tmdbRevenueMetric) &&
      Number.isFinite(revenue?.normalizedINR)
        ? { ...revenue, metric: tmdbRevenueMetric }
        : null,
  };
  const datasetBudgets = lookup.records.flatMap((record) =>
    record.metrics.budget
      ? [{
          ...record.metrics.budget,
          title: record.title,
          year: record.year,
          language: record.language || null,
          industry: record.industry || null,
          industryScope: record.industryScope,
          rowNumber: record.rowNumber,
        }]
      : [],
  );
  const datasetRecords = lookup.records.map((record) => ({
    title: record.title,
    year: record.year,
    language: record.language || null,
    industry: record.industry || null,
    industryScope: record.industryScope,
    source: record.source.name,
    sourceId: record.source.sourceId,
    sourceFile: record.source.file,
    rowNumber: record.rowNumber,
    metrics: record.metrics,
  }));
  const boxOfficeCollections = lookup.records.flatMap((record) =>
    ["indiaGross", "overseasGross", "worldwideGross"].flatMap((key) => {
      const financialMetric = record.metrics[key];
      return financialMetric
        ? [{
            ...financialMetric,
            title: record.title,
            year: record.year,
            language: record.language || null,
            industry: record.industry || null,
            industryScope: record.industryScope,
            rowNumber: record.rowNumber,
          }]
        : [];
    }),
  );

  const financialData = {
    status: lookup.status,
    matchedRecordCount: lookup.matchedRecordCount,
    sourceAvailability: lookup.sourceAvailability,
    warnings: lookup.warnings,
    financialConfig: lookup.financialConfig ?? DEFAULT_MOVIE_FINANCIAL_CONFIG,
    budget: {
      tmdb: tmdbBudget,
      datasetCandidates: datasetBudgets,
      fallbackCandidates: tmdbBudget ? [] : datasetBudgets,
      fallbackStatus: tmdbBudget
        ? "tmdb_primary"
        : datasetBudgets.length === 0
          ? "unavailable"
          : datasetBudgets.length === 1
            ? "dataset_fallback"
            : "multiple_candidates",
    },
    revenue,
    tmdbFinancialEvidence,
    boxOfficeCollections,
    datasetRecords,
  };
  financialData.hasConflicts = hasConflictingMetricCandidates([{ financialData }]);
  return financialData;
}

function uniqueHistoricalMovies(
  tmdbData,
  cutoffYear = getHistoricalCutoffYear(),
) {
  const movies = new Map();
  for (const person of tmdbData?.people ?? []) {
    for (const movie of person.films ?? []) {
      if (
        Number.isSafeInteger(movie?.id) &&
        isEligibleHistoricalMovie(movie, cutoffYear)
      ) movies.set(movie.id, movie);
    }
  }
  for (const movie of [
    ...(tmdbData?.comparableFilms ?? []),
    ...(tmdbData?.productionCompany?.films ?? []),
  ]) {
    if (
      Number.isSafeInteger(movie?.id) &&
      isEligibleHistoricalMovie(movie, cutoffYear)
    ) movies.set(movie.id, movie);
  }
  return [...movies.values()];
}

function hasConflictingMetricCandidates(movies) {
  const candidatesByMetric = new Map();
  for (const movie of movies) {
    const financialData = movie.financialData;
    const datasetRecords = financialData?.datasetRecords ?? [];
    for (const record of datasetRecords) {
      for (const [metricName, value] of Object.entries(record.metrics ?? {})) {
        if (!Number.isFinite(value?.normalizedINR)) continue;
        const candidates = candidatesByMetric.get(metricName) ?? [];
        candidates.push(value.normalizedINR);
        candidatesByMetric.set(metricName, candidates);
      }
    }
    const tmdbBudget = financialData?.tmdbFinancialEvidence?.budget;
    if (Number.isFinite(tmdbBudget?.normalizedINR)) {
      const candidates = candidatesByMetric.get("budget") ?? [];
      candidates.push(tmdbBudget.normalizedINR);
      candidatesByMetric.set("budget", candidates);
    }
    const tmdbGross = financialData?.tmdbFinancialEvidence?.gross;
    if (tmdbGross && Number.isFinite(tmdbGross.normalizedINR)) {
      const candidates = candidatesByMetric.get(tmdbGross.metric) ?? [];
      candidates.push(tmdbGross.normalizedINR);
      candidatesByMetric.set(tmdbGross.metric, candidates);
    }
  }
  return [...candidatesByMetric.values()].some((candidates) => {
    const distinctCandidates = new Set(candidates);
    return distinctCandidates.size > 1;
  });
}

export function analyzeHistoricalDatasetFinancials(
  tmdbData,
  { cutoffYear = getHistoricalCutoffYear() } = {},
) {
  const movies = uniqueHistoricalMovies(tmdbData, cutoffYear);
  let datasetMatchedMovieCount = 0;
  let tmdbOnlyFinancialMovieCount = 0;
  let tmdbOnlyUsableFinancialMovieCount = 0;
  let ambiguousFinancialMovieCount = 0;
  let conflictingFinancialDataMovieCount = 0;
  let datasetRecordCount = 0;
  const performanceComparisons = [];
  let moviesWithUsableFinancialData = 0;
  let currencyAssumption =
    DEFAULT_MOVIE_FINANCIAL_CONFIG.datasetCurrencyAssumption;

  for (const movie of movies) {
    const financialData = movie.financialData;
    currencyAssumption =
      financialData?.financialConfig?.datasetCurrencyAssumption ?? currencyAssumption;
    const records = financialData?.datasetRecords ?? [];
    const hasDatasetMatch =
      financialData?.status === "matched" && financialData.matchedRecordCount > 0;
    if (hasDatasetMatch) datasetMatchedMovieCount += 1;
    if (records.length > 1) ambiguousFinancialMovieCount += 1;
    const hasTmdbFinancialValues =
      Number.isFinite(movie.budget) || Number.isFinite(movie.revenue);
    if (hasTmdbFinancialValues && !hasDatasetMatch) {
      tmdbOnlyFinancialMovieCount += 1;
    }
    datasetRecordCount += records.length;
    if (financialData?.hasConflicts || hasConflictingMetricCandidates([movie])) {
      conflictingFinancialDataMovieCount += 1;
    }
    const comparisons = getHistoricalMovieFinancialComparisons(movie);
    if (comparisons.length) moviesWithUsableFinancialData += 1;
    if (!hasDatasetMatch && comparisons.some(({ sourceId }) => sourceId === "tmdb")) {
      tmdbOnlyUsableFinancialMovieCount += 1;
    }
    performanceComparisons.push(...comparisons);
  }

  const financialCoveragePercent = movies.length
    ? Math.round((moviesWithUsableFinancialData / movies.length) * 100)
    : 0;
  return {
    historicalMoviesRetrieved: movies.length,
    historicalMoviesEnriched: datasetMatchedMovieCount,
    datasetMatchedMovieCount,
    datasetRecordCount,
    moviesWithUsableFinancialData,
    tmdbOnlyFinancialMovieCount,
    tmdbOnlyUsableFinancialMovieCount,
    ambiguousFinancialMovieCount,
    moviesWithUnavailableFinancialData: movies.length - moviesWithUsableFinancialData,
    missingFinancialMovieCount: movies.length - moviesWithUsableFinancialData,
    moviesWithConflictingFinancialData: conflictingFinancialDataMovieCount,
    conflictingFinancialMovieCount: conflictingFinancialDataMovieCount,
    financialCoveragePercent,
    datasetPerformanceComparisonCount: performanceComparisons.length,
    performanceComparisons,
    usedInRiskScore: performanceComparisons.length > 0,
    currencyAssumption,
    explanation:
      "The risk model uses source-consistent, INR-normalized historical gross-to-budget ratios. Dataset INR values follow the configured project assumption and remain unverified. TMDB financial amounts without an explicitly configured currency and gross metric are display-only.",
  };
}

export function getHistoricalMovieFinancialComparisons(movie) {
  const financialData = movie?.financialData;
  if (!financialData || financialData.hasConflicts) return [];
  const candidates = [];
  for (const record of financialData.datasetRecords ?? []) {
    const budget = record.metrics?.budget;
    if (!Number.isFinite(budget?.normalizedINR) || budget.normalizedINR <= 0) continue;
    for (const metricName of ["indiaGross", "overseasGross", "worldwideGross"]) {
      const gross = record.metrics?.[metricName];
      if (!Number.isFinite(gross?.normalizedINR) || gross.normalizedINR <= 0) continue;
      const grossToBudgetRatio = gross.normalizedINR / budget.normalizedINR;
      if (!Number.isFinite(grossToBudgetRatio)) continue;
      candidates.push({
        movieId: movie.id,
        title: movie.title,
        releaseYear: movie.releaseDate?.slice(0, 4) ?? null,
        source: record.source,
        sourceId: record.sourceId,
        sourceFile: record.sourceFile,
        rowNumber: record.rowNumber,
        metric: metricName,
        sourceMetric: gross.metric,
        grossToBudgetRatio,
        grossOriginalValue: gross.originalValue,
        budgetOriginalValue: budget.originalValue,
        grossUnit: gross.originalUnit,
        budgetUnit: budget.originalUnit,
        grossINR: gross.normalizedINR,
        budgetINR: budget.normalizedINR,
        currency: "INR",
        currencyStatus: gross.currencyStatus,
        conversionRate: gross.conversionRate,
        conversionDate: gross.conversionDate,
        conversionSource: gross.conversionSource,
        verificationStatus: "unverified",
      });
    }
  }

  for (const [metricName, grossMetric] of Object.entries(
    financialData.tmdbFinancialEvidence ?? {},
  )) {
    const budget = financialData.tmdbFinancialEvidence?.budget;
    if (
      metricName === "budget" ||
      !Number.isFinite(budget?.normalizedINR) ||
      !Number.isFinite(grossMetric?.normalizedINR) ||
      budget.normalizedINR <= 0 ||
      grossMetric.normalizedINR <= 0
    ) continue;
    const grossToBudgetRatio = grossMetric.normalizedINR / budget.normalizedINR;
    if (!Number.isFinite(grossToBudgetRatio)) continue;
    candidates.push({
      movieId: movie.id,
      title: movie.title,
      releaseYear: movie.releaseDate?.slice(0, 4) ?? null,
      source: "TMDB",
      sourceId: "tmdb",
      sourceFile: null,
      rowNumber: null,
      metric: grossMetric.metric,
      sourceMetric: grossMetric.metric,
      grossToBudgetRatio,
      grossOriginalValue: grossMetric.originalValue,
      budgetOriginalValue: budget.originalValue,
      grossUnit: grossMetric.originalUnit,
      budgetUnit: budget.originalUnit,
      grossINR: grossMetric.normalizedINR,
      budgetINR: budget.normalizedINR,
      currency: "INR",
      currencyStatus: grossMetric.currencyStatus,
      conversionRate: grossMetric.conversionRate,
      conversionDate: grossMetric.conversionDate,
      conversionSource: grossMetric.conversionSource,
      verificationStatus: "unverified",
    });
  }

  const byMetric = new Map();
  for (const candidate of candidates) {
    const current = byMetric.get(candidate.metric);
    if (!current) byMetric.set(candidate.metric, candidate);
    else if (current.grossToBudgetRatio !== candidate.grossToBudgetRatio) {
      return [];
    }
  }
  return [...byMetric.values()];
}

function safeSourceFailure(source, error) {
  const status = error instanceof DatasetFormatError ? "invalid" : "unavailable";
  return {
    records: [],
    status: {
      ...source,
      status,
      recordCount: 0,
      message: status === "invalid"
        ? "Dataset format is invalid."
        : "Dataset file could not be read.",
    },
  };
}

function loadCsvRecords(buffer, financialConfig) {
  const rows = parseCsv(buffer.toString("utf8").replace(/^\uFEFF/, ""));
  return rows.map((row, index) => csvRecord(row, index + 2, financialConfig)).filter(Boolean);
}

function loadWorkbookRecords(buffer, financialConfig) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const sheet = workbook.Sheets.Movies;
  if (!sheet) throw new DatasetFormatError('Workbook is missing the "Movies" sheet.');
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true });
  if (rows.length === 0 || workbookRequiredColumns.some((column) =>
    !Object.hasOwn(rows[0], column),
  )) {
    throw new DatasetFormatError('Workbook "Movies" sheet is missing required columns.');
  }
  return rows.map((row, index) => workbookRecord(row, index + 2, financialConfig)).filter(Boolean);
}

export function createMovieFinancialDataService({
  csvPath = join(dataDirectory, csvFileName),
  workbookPath = join(dataDirectory, workbookFileName),
  readFileImpl = readFile,
  financialConfig = DEFAULT_MOVIE_FINANCIAL_CONFIG,
} = {}) {
  const resolvedConfig = resolveFinancialConfig(financialConfig);
  let indexPromise;
  async function getIndex() {
    if (!indexPromise) {
      indexPromise = Promise.all([
        readFileImpl(csvPath)
          .then((buffer) => {
            const records = loadCsvRecords(buffer, resolvedConfig);
            return {
              records,
              status: { ...csvSource, status: "available", recordCount: records.length },
            };
          })
          .catch((error) => safeSourceFailure(csvSource, error)),
        readFileImpl(workbookPath)
          .then((buffer) => {
            const records = loadWorkbookRecords(buffer, resolvedConfig);
            return {
              records,
              status: { ...workbookSource, status: "available", recordCount: records.length },
            };
          })
          .catch((error) => safeSourceFailure(workbookSource, error)),
      ]).then(([csv, workbook]) =>
        createIndex(
          [...csv.records, ...workbook.records],
          [csv.status, workbook.status],
          resolvedConfig,
        ),
      );
    }
    return indexPromise;
  }

  return {
    async lookup({ title, releaseYear, language, industry } = {}) {
      const index = await getIndex();
      return index.lookup({ title, releaseYear, language, industry });
    },
  };
}

export function unavailableMovieFinancialData(
  message = "Financial dataset lookup is not configured.",
) {
  return unavailableFinancialData(
    "unavailable",
    [
      { ...csvSource, status: "unavailable", recordCount: 0, message: "Financial data service is not configured." },
      { ...workbookSource, status: "unavailable", recordCount: 0, message: "Financial data service is not configured." },
    ],
    message,
  );
}
