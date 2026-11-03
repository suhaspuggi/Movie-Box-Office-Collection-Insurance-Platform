import {
  analyzeHistoricalDatasetFinancials,
  getHistoricalMovieFinancialComparisons,
} from "./movieFinancialDataService.js";
import {
  filterHistoricalMovieData,
  getHistoricalCutoffYear,
} from "./historicalMovieEligibility.js";

const RATIO_DECIMAL_PLACES = 6;
const PERCENTAGE_DECIMAL_PLACES = 2;
const MONEY_DECIMAL_PLACES = 2;
const tmdbLanguageAliases = Object.freeze({
  assamese: "as",
  arabic: "ar",
  bengali: "bn",
  chinese: "zh",
  english: "en",
  french: "fr",
  gujarati: "gu",
  hindi: "hi",
  japanese: "ja",
  kannada: "kn",
  korean: "ko",
  malayalam: "ml",
  marathi: "mr",
  nepali: "ne",
  odia: "or",
  persian: "fa",
  punjabi: "pa",
  russian: "ru",
  sanskrit: "sa",
  spanish: "es",
  tamil: "ta",
  telugu: "te",
  turkish: "tr",
  urdu: "ur",
});

export const ACADEMIC_RISK_BAND_CONFIG = Object.freeze({
  maximumLowShortfallRatio: 0.2,
  maximumModerateShortfallRatio: 0.5,
  disclaimer:
    "Illustrative academic classification only; thresholds are not actuarially validated and do not determine policy eligibility.",
});

export const MINIMUM_COMPARABLE_FILMS = 3;

export const COMMERCIAL_RISK_CONFIG = Object.freeze({
  weights: Object.freeze({
    comparableFilmPerformance: 30,
    directorHistory: 25,
    producerHistory: 20,
    castHistory: 15,
    budgetAndProduction: 10,
    productionCompanyHistory: 10,
  }),
  grossToBudgetRiskThresholds: Object.freeze({
    highRiskBelow: 1,
    moderateRiskBelow: 2,
  }),
  categoryThresholds: Object.freeze({
    lowRiskBelow: 35,
    moderateRiskBelow: 65,
  }),
  unverifiedSourceConfidenceMultiplier: 0.6,
  financialMetricWeights: Object.freeze({
    indiaGross: 1,
    overseasGross: 1,
    worldwideGross: 1,
  }),
  disclaimer:
    "Illustrative academic decision-support only. TMDB metadata and financial amounts are unverified, may be incomplete or inaccurate, and are not eligible theatrical revenue. Reviewers must verify information and make all underwriting decisions.",
});

function rounded(value, decimalPlaces) {
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(decimalPlaces));
}

function medianValue(values) {
  const sorted = [...values].sort((left, right) => left - right);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : sorted[middle - 1] / 2 + sorted[middle] / 2;
}

function scoreFromFilmDetails(films, thresholds, financialMetricWeights) {
  const financialMetrics = Object.keys(financialMetricWeights).filter(
    (metric) => financialMetricWeights[metric] > 0,
  );
  const uniqueFilms = new Map();
  for (const film of films) {
    const identity = Number.isSafeInteger(film?.id)
      ? `tmdb:${film.id}`
      : `${film?.title ?? ""}|${film?.releaseDate ?? ""}`;
    if (!uniqueFilms.has(identity)) uniqueFilms.set(identity, film);
  }
  const perFilm = [];
  const comparisons = [];
  for (const film of uniqueFilms.values()) {
    const filmComparisons = getHistoricalMovieFinancialComparisons(film)
      .filter(({ metric }) => financialMetrics.includes(metric));
    if (!filmComparisons.length) continue;
    const metricEvidence = filmComparisons.map((comparison) => {
      const score =
        comparison.grossToBudgetRatio < thresholds.highRiskBelow
          ? 80
          : comparison.grossToBudgetRatio < thresholds.moderateRiskBelow
            ? 55
            : 30;
      const scoredComparison = { ...comparison, score };
      comparisons.push(scoredComparison);
      return scoredComparison;
    });
    perFilm.push({
      id: film.id,
      title: film.title,
      score:
        metricEvidence.reduce(
          (total, item) => total + item.score * financialMetricWeights[item.metric],
          0,
        ) /
        metricEvidence.reduce(
          (total, item) => total + financialMetricWeights[item.metric],
          0,
        ),
      metricEvidence,
    });
  }
  if (perFilm.length === 0) return null;
  const ratios = comparisons
    .map(({ grossToBudgetRatio }) => grossToBudgetRatio)
    .sort((left, right) => left - right);
  const middle = Math.floor(ratios.length / 2);
  const medianRatio =
    ratios.length % 2 === 0
      ? ratios[middle - 1] / 2 + ratios[middle] / 2
      : ratios[middle];
  return {
    score: Math.round(
      perFilm.reduce((total, item) => total + item.score, 0) /
        perFilm.length,
    ),
    financialFilmCount: perFilm.length,
    returnedFilmCount: uniqueFilms.size,
    missingFinancialFilmCount: uniqueFilms.size - perFilm.length,
    medianGrossToBudgetRatio: rounded(medianRatio, RATIO_DECIMAL_PLACES),
    metricBreakdown: Object.fromEntries(
      financialMetrics.map((metric) => {
        const values = comparisons.filter((item) => item.metric === metric);
        const metricScores = perFilm.flatMap((film) =>
          film.metricEvidence
            .filter((item) => item.metric === metric)
            .map(({ score }) => score),
        );
        return [
          metric,
          {
            comparisonCount: values.length,
            medianGrossToBudgetRatio: rounded(
              medianValue(values.map(({ grossToBudgetRatio }) => grossToBudgetRatio)),
              RATIO_DECIMAL_PLACES,
            ),
            score: metricScores.length
              ? Math.round(metricScores.reduce((total, score) => total + score, 0) / metricScores.length)
              : null,
          },
        ];
      }),
    ),
    comparisons,
    films: perFilm.map(({ title }) => title),
  };
}

function matchingComparableFilms(film, candidates) {
  const expectedLanguage =
    tmdbLanguageAliases[normalizedLabel(film?.language)] ??
    normalizedLabel(film?.language);
  const expectedGenre = normalizedLabel(film?.genre);
  const matched = [];
  const excluded = [];
  for (const candidate of candidates) {
    const languageMatches =
      expectedLanguage &&
      normalizedLabel(candidate?.language) === expectedLanguage;
    const genres = Array.isArray(candidate?.genres)
      ? candidate.genres.map(({ name }) => normalizedLabel(name))
      : [];
    const genreMatches = expectedGenre && genres.includes(expectedGenre);
    if (languageMatches && genreMatches) {
      matched.push(candidate);
      continue;
    }
    excluded.push({
      title: candidate?.title ?? "Untitled TMDB result",
      reason: !languageMatches
        ? "TMDB original language does not match the application language."
        : "TMDB genres do not include the application genre.",
    });
  }
  return { matched, excluded };
}

export function classifyCommercialRiskCategory(score, thresholds = COMMERCIAL_RISK_CONFIG.categoryThresholds) {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new TypeError("Commercial risk score must be between 0 and 100.");
  }
  return score < thresholds.lowRiskBelow
    ? "low"
    : score < thresholds.moderateRiskBelow
      ? "moderate"
      : "high";
}

export function analyzeCommercialFilmRisk(
  input,
  {
    config = COMMERCIAL_RISK_CONFIG,
    historicalCutoffYear = input.historicalCutoffYear ?? getHistoricalCutoffYear(),
  } = {},
) {
  const weights = config?.weights;
  const grossToBudgetRiskThresholds = config?.grossToBudgetRiskThresholds;
  const categoryThresholds = config?.categoryThresholds;
  const financialMetricWeights = config?.financialMetricWeights;
  if (!weights || !grossToBudgetRiskThresholds || !categoryThresholds || !financialMetricWeights) {
    throw new TypeError("Commercial risk configuration is invalid.");
  }
  const weightTotal = Object.values(weights).reduce((total, weight) => total + weight, 0);
  if (
    Object.keys(COMMERCIAL_RISK_CONFIG.weights).some(
      (factor) => !Number.isFinite(weights[factor]) || weights[factor] < 0,
    ) ||
    !Number.isFinite(weightTotal) ||
    weightTotal <= 0 ||
    Object.keys(financialMetricWeights).length === 0 ||
    Object.entries(financialMetricWeights).some(([metric, weight]) =>
      !["indiaGross", "overseasGross", "worldwideGross"].includes(metric) ||
      !Number.isFinite(weight) ||
      weight < 0,
    ) ||
    Object.values(financialMetricWeights).every((weight) => weight === 0) ||
    !Number.isFinite(grossToBudgetRiskThresholds.highRiskBelow) ||
    grossToBudgetRiskThresholds.highRiskBelow <= 0 ||
    !Number.isFinite(grossToBudgetRiskThresholds.moderateRiskBelow) ||
    grossToBudgetRiskThresholds.highRiskBelow >= grossToBudgetRiskThresholds.moderateRiskBelow ||
    !Number.isFinite(categoryThresholds.lowRiskBelow) ||
    categoryThresholds.lowRiskBelow < 0 ||
    !Number.isFinite(categoryThresholds.moderateRiskBelow) ||
    categoryThresholds.lowRiskBelow >= categoryThresholds.moderateRiskBelow ||
    categoryThresholds.moderateRiskBelow > 100 ||
    !Number.isFinite(config.unverifiedSourceConfidenceMultiplier) ||
    config.unverifiedSourceConfidenceMultiplier < 0 ||
    config.unverifiedSourceConfidenceMultiplier > 1
  ) {
    throw new TypeError("Commercial risk configuration is invalid.");
  }

  const eligibleHistoricalData = filterHistoricalMovieData({
    people: Array.isArray(input.people) ? input.people : [],
    comparableFilms: Array.isArray(input.comparableFilms)
      ? input.comparableFilms
      : [],
    productionCompany: input.productionCompany ?? null,
  }, historicalCutoffYear);
  const people = eligibleHistoricalData.people;
  const comparableCandidates = eligibleHistoricalData.comparableFilms;
  const comparableReview = matchingComparableFilms(
    input.film,
    comparableCandidates,
  );
  const directorFilms = people
    .filter(({ role }) => role === "director")
    .flatMap(({ films }) => films ?? []);
  const requestedDirectorExperienceStatus =
    input.directorExperienceStatus ?? "UNKNOWN";
  const directorExperienceStatus =
    requestedDirectorExperienceStatus === "DEBUT"
      ? directorFilms.length === 0 ? "DEBUT" : "UNKNOWN"
      : requestedDirectorExperienceStatus === "EXPERIENCED"
        ? directorFilms.length > 0 ? "EXPERIENCED" : "UNKNOWN"
        : directorFilms.length > 0 ? "EXPERIENCED" : "UNKNOWN";
  const directorExperienceConflict =
    requestedDirectorExperienceStatus !== "UNKNOWN" &&
    requestedDirectorExperienceStatus !== directorExperienceStatus;
  const producerFilms = people
    .filter(({ role }) => role === "producer")
    .flatMap(({ films }) => films ?? []);
  const castFilms = people
    .filter(({ role }) => role === "cast")
    .flatMap(({ films }) => films ?? []);
  const productionCompanyFilms =
    eligibleHistoricalData.productionCompany?.films ?? [];
  const financialEvidenceSummary = analyzeHistoricalDatasetFinancials({
    people,
    comparableFilms: comparableCandidates,
    productionCompany: eligibleHistoricalData.productionCompany,
  }, { cutoffYear: historicalCutoffYear });
  const factors = [
    {
      key: "comparableFilmPerformance",
      label: "Comparable-film performance",
      weight: weights.comparableFilmPerformance,
      evidence: scoreFromFilmDetails(
        comparableReview.matched,
        grossToBudgetRiskThresholds,
        financialMetricWeights,
      ),
    },
    {
      key: "directorHistory",
      label: "Director history",
      weight: weights.directorHistory,
      evidence: scoreFromFilmDetails(directorFilms, grossToBudgetRiskThresholds, financialMetricWeights),
    },
    {
      key: "producerHistory",
      label: "Producer history",
      weight: weights.producerHistory,
      evidence: scoreFromFilmDetails(producerFilms, grossToBudgetRiskThresholds, financialMetricWeights),
    },
    {
      key: "castHistory",
      label: "Cast history",
      weight: weights.castHistory,
      evidence: scoreFromFilmDetails(castFilms, grossToBudgetRiskThresholds, financialMetricWeights),
    },
    {
      key: "budgetAndProduction",
      label: "Budget and production factors",
      weight: weights.budgetAndProduction,
      evidence: null,
    },
    {
      key: "productionCompanyHistory",
      label: "Production-company history",
      weight: weights.productionCompanyHistory,
      evidence: scoreFromFilmDetails(
        productionCompanyFilms,
        grossToBudgetRiskThresholds,
        financialMetricWeights,
      ),
    },
  ];
  const availableWeight = factors.reduce(
    (total, factor) => total + (factor.evidence ? factor.weight : 0),
    0,
  );
  const dataCompletenessPercent = Math.round(
    (availableWeight / weightTotal) * 100,
  );
  const financialCoveragePercent =
    financialEvidenceSummary.financialCoveragePercent ?? 0;
  const confidenceScore = Math.round(
    dataCompletenessPercent *
      (financialCoveragePercent / 100) *
      config.unverifiedSourceConfidenceMultiplier,
  );
  const missingInformation = factors
    .filter(({ evidence }) => !evidence)
    .map(({ key, label }) => {
      if (key === "directorHistory" && directorExperienceStatus === "DEBUT") {
        return "Director is reviewer-confirmed as a debut; director history is unavailable and excluded without a negative score.";
      }
      if (key === "directorHistory" && directorExperienceStatus === "UNKNOWN") {
        return "Director experience is unknown or unconfirmed; confirm prior released feature-film history.";
      }
      return key === "budgetAndProduction"
        ? `${label}: no separately validated production-factor method is configured; this factor is excluded from the weighted score.`
        : `${label}: no source-consistent INR gross-to-budget ratios are available; this factor is excluded from the weighted score.`;
    });
  if (directorExperienceConflict) {
    missingInformation.push(
      `The requested director experience status (${requestedDirectorExperienceStatus}) conflicts with the returned released-credit history; status is reported as UNKNOWN for reviewer confirmation.`,
    );
  }
  if (!input.film?.language) missingInformation.push("Film language is not recorded.");
  if (!input.film?.genre) missingInformation.push("Film genre is not recorded.");
  if ((input.applicationReviewFlags ?? []).length) {
    missingInformation.push(
      `${input.applicationReviewFlags.length} saved application review flag(s) remain review-only because no validated numeric scoring mapping is configured.`,
    );
  }
  for (const film of comparableReview.excluded) {
    missingInformation.push(
      `${film.title} was not used as a comparable: ${film.reason}`,
    );
  }

  const factorBreakdown = factors.map((factor) => ({
    key: factor.key,
    label: factor.label,
    weight: factor.weight,
    effectiveWeightPercent: factor.evidence && availableWeight
      ? rounded((factor.weight / availableWeight) * 100, PERCENTAGE_DECIMAL_PLACES)
      : 0,
    contributionToOverallRiskScore: factor.evidence && availableWeight
      ? rounded((factor.weight / availableWeight) * factor.evidence.score, PERCENTAGE_DECIMAL_PLACES)
      : 0,
    score: factor.evidence?.score ?? null,
    available: Boolean(factor.evidence),
    financialFilmCount: factor.evidence?.financialFilmCount ?? 0,
    medianGrossToBudgetRatio:
      factor.evidence?.medianGrossToBudgetRatio ?? null,
    metricBreakdown: factor.evidence?.metricBreakdown ?? {},
    financialComparisons: factor.evidence?.comparisons ?? [],
    explanation: factor.evidence
      ? `${factor.evidence.financialFilmCount} unique historical movie(s) contributed source-consistent INR ratios. India, overseas, and worldwide gross are scored separately per movie; available metric risk scores are averaged per movie and then across movies. Figures are unverified.`
      : "No usable source-consistent INR gross-to-budget ratio is available; this factor is excluded from the weighted score.",
  }));
  const financialFactors = factorBreakdown.filter(
    ({ key, available }) =>
      available &&
      key !== "budgetAndProduction",
  );
  const financialFactorWeight = financialFactors.reduce(
    (total, factor) => total + factor.weight,
    0,
  );
  const financialPerformance = {
    available: financialFactorWeight > 0,
    score: financialFactorWeight
      ? Math.round(
          financialFactors.reduce(
            (total, factor) => total + factor.weight * factor.score,
            0,
          ) / financialFactorWeight,
        )
      : null,
    effectiveWeightPercent: availableWeight
      ? rounded((financialFactorWeight / availableWeight) * 100, PERCENTAGE_DECIMAL_PLACES)
      : 0,
    contributionToOverallRiskScore: rounded(
      financialFactors.reduce(
        (total, factor) => total + factor.contributionToOverallRiskScore,
        0,
      ),
      PERCENTAGE_DECIMAL_PLACES,
    ),
    includedFactorKeys: financialFactors.map(({ key }) => key),
  };
  const weightedScore = factors.reduce(
    (total, factor) =>
      total + (factor.evidence ? factor.weight * factor.evidence.score : 0),
    0,
  );
  const riskScore = availableWeight
    ? Math.max(0, Math.min(100, Math.round(weightedScore / availableWeight)))
    : null;
  const assessmentStatus = availableWeight ? "ASSESSED" : "INSUFFICIENT_DATA";
  const confidenceLevel =
    confidenceScore >= 67 ? "high" : confidenceScore >= 34 ? "moderate" : "low";

  return {
    status: availableWeight ? "assessed" : "insufficient_data",
    assessmentStatus,
    confidence: confidenceScore,
    directorExperienceStatus,
    historicalCutoffYear,
    riskScore,
    riskCategory: riskScore === null
      ? null
      : classifyCommercialRiskCategory(riskScore, categoryThresholds),
    scoringMethodology: {
      weights: { ...weights },
      configuredWeightTotal: weightTotal,
      availableFactorWeightsAreNormalized: true,
      grossToBudgetRiskThresholds: { ...grossToBudgetRiskThresholds },
      factorScores: {
        belowHighRiskThreshold: 80,
        belowModerateRiskThreshold: 55,
        atOrAboveModerateRiskThreshold: 30,
      },
      categoryThresholds: { ...categoryThresholds },
      financialMetricWeights: { ...financialMetricWeights },
      confidenceFormula:
        "round(available factor-weight coverage % × INR-usable historical financial coverage % ÷ 100 × unverified-source confidence multiplier)",
    },
    factorBreakdown,
    financialPerformance,
    comparableFilmReview: {
      confirmedFilmCount: comparableCandidates.length,
      includedFilmCount: comparableReview.matched.length,
      includedFilms: comparableReview.matched.map(({ title }) => title),
      excludedFilms: comparableReview.excluded,
    },
    explanation: availableWeight
      ? "The score is the weighted mean of available illustrative factor scores, with available factor weights normalized to 100%. Each factor uses source-consistent INR-normalized gross-to-budget ratios, including matching dataset records; unknown-currency TMDB amounts are display-only. Missing factors are excluded rather than assigned a risk score."
      : "Insufficient Data — Risk Not Assessed. No valid weighted risk factor is available, so no risk score or category is assigned.",
    dataQuality: {
      dataCompletenessPercent,
      confidenceScore,
      confidenceLevel,
      confidenceComponents: {
        availableFactorWeightCoveragePercent: dataCompletenessPercent,
        financialCoveragePercent: financialCoveragePercent,
        unverifiedSourceConfidenceMultiplier:
          config.unverifiedSourceConfidenceMultiplier,
      },
      confidenceExplanation:
        `Confidence is ${dataCompletenessPercent}% available factor-weight coverage × ${financialCoveragePercent}% usable historical financial coverage × ${config.unverifiedSourceConfidenceMultiplier} unverified-source multiplier, rounded to ${confidenceScore}%. Missing factors, including unavailable director history, reduce factor-weight coverage; they do not increase the risk score.`,
      source: "Dataset INR project assumption and any explicitly currency-configured TMDB evidence; all values are unverified",
      applicationReviewFlagCount: (input.applicationReviewFlags ?? []).length,
      ...financialEvidenceSummary,
    },
    missingInformation,
    disclaimer: config.disclaimer,
  };
}

function normalizedCurrency(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function normalizedLabel(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizedGenres(value) {
  return Array.isArray(value)
    ? value.map(normalizedLabel).filter(Boolean)
    : [];
}

function insufficientData(reasons, metrics = null) {
  return {
    status: "insufficient_data",
    reasons,
    metrics,
    classification: null,
  };
}

function validNonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function classifyRiskBand(
  revenueShortfallRatio,
  config = ACADEMIC_RISK_BAND_CONFIG,
) {
  const { maximumLowShortfallRatio, maximumModerateShortfallRatio } = config;
  if (
    !Number.isFinite(maximumLowShortfallRatio) ||
    !Number.isFinite(maximumModerateShortfallRatio) ||
    maximumLowShortfallRatio < 0 ||
    maximumLowShortfallRatio >= maximumModerateShortfallRatio ||
    maximumModerateShortfallRatio > 1
  ) {
    throw new TypeError("Risk-band thresholds must be ordered values between 0 and 1.");
  }
  if (!Number.isFinite(revenueShortfallRatio) || revenueShortfallRatio < 0) {
    throw new TypeError("Revenue shortfall ratio must be a non-negative finite number.");
  }

  const band =
    revenueShortfallRatio <= maximumLowShortfallRatio
      ? "low"
      : revenueShortfallRatio <= maximumModerateShortfallRatio
        ? "moderate"
        : "high";
  return {
    band,
    basis: "revenue_shortfall_ratio",
    thresholds: {
      maximumLowShortfallRatio,
      maximumModerateShortfallRatio,
    },
    disclaimer: config.disclaimer ?? ACADEMIC_RISK_BAND_CONFIG.disclaimer,
  };
}

export function analyzeFilmFinancials(
  film,
  { riskBandConfig = ACADEMIC_RISK_BAND_CONFIG } = {},
) {
  const reasons = [];
  const productionBudget = film?.productionBudget;
  const eligibleRevenue = film?.eligibleRevenue;
  const budgetCurrency = normalizedCurrency(film?.budgetCurrency);
  const revenueCurrency = normalizedCurrency(film?.revenueCurrency);

  if (!validNonNegativeNumber(productionBudget)) {
    reasons.push("Production budget must be a finite non-negative number.");
  }
  if (!validNonNegativeNumber(eligibleRevenue)) {
    reasons.push("Verified eligible revenue must be present as a finite non-negative number.");
  }
  if (film?.revenueVerificationStatus !== "verified") {
    reasons.push("Eligible revenue must have verified status.");
  }
  if (typeof film?.revenueSource !== "string" || !film.revenueSource.trim()) {
    reasons.push("A revenue source is required.");
  }
  if (!budgetCurrency) reasons.push("A budget currency is required.");
  if (!revenueCurrency) reasons.push("A revenue currency is required.");
  if (budgetCurrency && revenueCurrency && budgetCurrency !== revenueCurrency) {
    reasons.push("Budget and eligible revenue currencies must match; conversion is not performed.");
  }
  if (reasons.length > 0) return insufficientData(reasons);

  const revenueShortfall = Math.max(productionBudget - eligibleRevenue, 0);
  const partialMetrics = {
    productionBudget: { value: rounded(productionBudget, MONEY_DECIMAL_PLACES), unit: budgetCurrency },
    eligibleRevenue: { value: rounded(eligibleRevenue, MONEY_DECIMAL_PLACES), unit: revenueCurrency },
    revenueShortfall: { value: rounded(revenueShortfall, MONEY_DECIMAL_PLACES), unit: budgetCurrency },
    revenueToBudgetRatio: { value: null, unit: "ratio" },
    revenueShortfallRatio: { value: null, unit: "ratio" },
    revenuePerformancePercentage: { value: null, unit: "percent" },
    rounding: {
      moneyDecimalPlaces: MONEY_DECIMAL_PLACES,
      ratioDecimalPlaces: RATIO_DECIMAL_PLACES,
      percentageDecimalPlaces: PERCENTAGE_DECIMAL_PLACES,
    },
  };

  if (productionBudget === 0) {
    return insufficientData(
      ["Production budget must be greater than zero to calculate budget-relative metrics."],
      partialMetrics,
    );
  }

  const revenueToBudgetRatio = eligibleRevenue / productionBudget;
  const revenueShortfallRatio = revenueShortfall / productionBudget;
  const revenuePerformancePercentage = revenueToBudgetRatio * 100;
  if (
    !Number.isFinite(revenueToBudgetRatio) ||
    !Number.isFinite(revenueShortfallRatio) ||
    !Number.isFinite(revenuePerformancePercentage)
  ) {
    return insufficientData(
      ["Financial values exceed the supported range for ratio metrics."],
      partialMetrics,
    );
  }

  return {
    status: "analyzed",
    reasons: [],
    metrics: {
      ...partialMetrics,
      revenueToBudgetRatio: {
        value: rounded(revenueToBudgetRatio, RATIO_DECIMAL_PLACES),
        unit: "ratio",
      },
      revenueShortfallRatio: {
        value: rounded(revenueShortfallRatio, RATIO_DECIMAL_PLACES),
        unit: "ratio",
      },
      revenuePerformancePercentage: {
        value: rounded(revenuePerformancePercentage, PERCENTAGE_DECIMAL_PLACES),
        unit: "percent",
      },
    },
    classification: classifyRiskBand(revenueShortfallRatio, riskBandConfig),
    disclaimer:
      "Academic analysis only; this result is not an underwriting decision, policy eligibility determination, premium, or claim payout.",
  };
}

function comparableRevenueToBudgetRatio(film, target) {
  const candidateId = String(film?._id ?? film?.id ?? "");
  if (
    film?.revenueVerificationStatus !== "verified" ||
    typeof film?.revenueSource !== "string" ||
    !film.revenueSource.trim() ||
    normalizedCurrency(film?.budgetCurrency) !== target.budgetCurrency ||
    normalizedCurrency(film?.revenueCurrency) !== target.revenueCurrency ||
    !validNonNegativeNumber(film?.eligibleRevenue) ||
    !validNonNegativeNumber(film?.productionBudget) ||
    film.productionBudget === 0 ||
    (target.id && candidateId && candidateId === target.id)
  ) {
    return null;
  }

  const language = normalizedLabel(film.language);
  const genres = normalizedGenres(film.genres);
  if (!target.language || language !== target.language || !genres.some((genre) => target.genres.has(genre))) {
    return null;
  }
  const ratio = film.eligibleRevenue / film.productionBudget;
  return Number.isFinite(ratio) ? ratio : null;
}

export function compareHistoricalFilms(
  film,
  comparisonFilms,
  { minimumComparableFilms = MINIMUM_COMPARABLE_FILMS } = {},
) {
  if (!Number.isInteger(minimumComparableFilms) || minimumComparableFilms < 1) {
    throw new TypeError("minimumComparableFilms must be a positive whole number.");
  }
  const target = {
    id: String(film?._id ?? film?.id ?? ""),
    budgetCurrency: normalizedCurrency(film?.budgetCurrency),
    revenueCurrency: normalizedCurrency(film?.revenueCurrency),
    language: normalizedLabel(film?.language),
    genres: new Set(normalizedGenres(film?.genres)),
  };
  if (!target.language || target.genres.size === 0) {
    return {
      status: "insufficient_comparables",
      reasons: ["Language and at least one genre are required to identify comparable films."],
      comparableFilmCount: 0,
      statistics: null,
    };
  }

  const ratios = comparisonFilms
    .map((candidate) => comparableRevenueToBudgetRatio(candidate, target))
    .filter((ratio) => ratio !== null)
    .sort((left, right) => left - right);
  if (ratios.length < minimumComparableFilms) {
    return {
      status: "insufficient_comparables",
      reasons: [
        `At least ${minimumComparableFilms} verified comparable films are required; ${ratios.length} were available.`,
      ],
      comparableFilmCount: ratios.length,
      statistics: null,
    };
  }

  const middle = Math.floor(ratios.length / 2);
  const median =
    ratios.length % 2 === 0
      ? ratios[middle - 1] / 2 + ratios[middle] / 2
      : ratios[middle];
  return {
    status: "compared",
    comparableFilmCount: ratios.length,
    statistics: {
      minimumRevenueToBudgetRatio: rounded(ratios[0], RATIO_DECIMAL_PLACES),
      medianRevenueToBudgetRatio: rounded(median, RATIO_DECIMAL_PLACES),
      maximumRevenueToBudgetRatio: rounded(ratios.at(-1), RATIO_DECIMAL_PLACES),
    },
    criteria: {
      matchingLanguage: true,
      atLeastOneSharedGenre: true,
      verifiedEligibleRevenueOnly: true,
      matchingCurrenciesOnly: true,
    },
    limitation:
      "Illustrative comparison only; no adjustments are made for release year, market size, production scale, distribution terms, or other film-specific factors.",
  };
}
