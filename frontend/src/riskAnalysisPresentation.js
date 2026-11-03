function validReleasedDate(value, today = new Date().toISOString().slice(0, 10)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value &&
    value <= today
  );
}

export function getPreviousMoviePerformance(
  analysis,
  today,
  cutoffYear = analysis?.historicalCutoffYear ?? 2025,
) {
  const movies = new Map();
  const addMovies = (entries, context) => {
    for (const movie of entries ?? []) {
      if (
        !movie ||
        !Number.isSafeInteger(movie.id) ||
        !validReleasedDate(movie.releaseDate, today) ||
        Number(movie.releaseDate.slice(0, 4)) > cutoffYear
      ) {
        continue;
      }
      const current = movies.get(movie.id) ?? { movie, contexts: new Set() };
      current.contexts.add(context);
      movies.set(movie.id, current);
    }
  };

  for (const person of analysis?.tmdbData?.people ?? []) {
    addMovies(person.films, `${person.role}: ${person.name}`);
  }
  addMovies(analysis?.tmdbData?.productionCompany?.films, "Production company");
  addMovies(analysis?.tmdbData?.comparableFilms, "Comparable film");

  return [...movies.values()]
    .map(({ movie, contexts }) => {
      const financialData = movie.financialData ?? null;
      const financialDataPresent =
        Number.isFinite(movie.budget) ||
        Number.isFinite(movie.revenue) ||
        Boolean(financialData?.budget?.fallbackCandidates?.length) ||
        Boolean(financialData?.boxOfficeCollections?.length);
      return {
        ...movie,
        evidenceContexts: [...contexts],
        dataStatus: "Available",
        financialDataStatus: financialDataPresent ? "Unverified" : "Missing",
        financialDataConflict: Boolean(financialData?.hasConflicts),
        financialData,
        releaseYear: movie.releaseDate.slice(0, 4),
      };
    })
    .sort((left, right) => right.releaseDate.localeCompare(left.releaseDate));
}

export function getHistoricalMovieFinancialDisplay(movie) {
  const financialData = movie.financialData;
  const tmdbBudget = financialData?.budget?.tmdb ??
    (Number.isFinite(movie.budget) && movie.budget > 0
      ? {
          value: movie.budget,
          metric: "TMDB-reported production budget",
          source: "TMDB",
          unit: "unknown",
          currency: null,
          verificationStatus: "unverified",
        }
      : null);
  const revenue = financialData?.revenue ??
    (Number.isFinite(movie.revenue) && movie.revenue > 0
      ? {
          value: movie.revenue,
          metric: "TMDB-reported revenue; type unspecified",
          source: "TMDB",
          unit: "unknown",
          currency: null,
          verificationStatus: "unverified",
        }
      : null);
  return {
    budget: tmdbBudget,
    datasetBudgetCandidates:
      financialData?.budget?.datasetCandidates ??
      financialData?.budget?.fallbackCandidates ??
      [],
    budgetFallbackCandidates: financialData?.budget?.fallbackCandidates ?? [],
    budgetFallbackStatus: financialData?.budget?.fallbackStatus ?? "unavailable",
    revenue,
    tmdbGross: financialData?.tmdbFinancialEvidence?.gross ?? null,
    boxOfficeCollections: financialData?.boxOfficeCollections ?? [],
    lookupStatus: financialData?.status ?? "unavailable",
    sourceAvailability: financialData?.sourceAvailability ?? [],
    warnings: financialData?.warnings ?? [],
  };
}

export function getHistoricalMetricStatus(
  candidates,
) {
  if (!candidates.length) return "Missing";

  const normalizedValues = candidates.map(({ normalizedINR }) => normalizedINR);
  const nativeUnits = candidates.map(({ unit }) => unit);
  const nativeCurrencies = candidates.map(({ currency }) => currency ?? null);
  const comparableNativeValues =
    candidates.every(({ value }) => Number.isFinite(value)) &&
    nativeUnits.every((unit) => typeof unit === "string" && unit && unit !== "unknown") &&
    new Set(nativeUnits).size === 1 &&
    new Set(nativeCurrencies).size === 1;
  const comparableValues = normalizedValues.every(Number.isFinite)
    ? normalizedValues
    : comparableNativeValues
      ? candidates.map(({ value }) => value)
      : [];
  if (comparableValues.length > 1 && new Set(comparableValues).size > 1) {
    return "Conflict";
  }

  return candidates.every(
    ({ verificationStatus }) => verificationStatus === "verified",
  )
    ? "Available"
    : "Unverified";
}

export function getHistoricalMetricScoringStatus(candidate, metricType, comparisons) {
  if (!candidate || typeof candidate.sourceId !== "string" || !candidate.sourceId) {
    return "Attribution unavailable";
  }

  const matchingComparisons = comparisons.filter((comparison) =>
    comparison.sourceId === candidate.sourceId &&
    comparison.rowNumber === (candidate.rowNumber ?? null) &&
    (metricType === "budget"
      ? ["indiaGross", "overseasGross", "worldwideGross"].includes(comparison.metric)
      : comparison.metric === metricType),
  );
  if (!matchingComparisons.length) return "Attribution unavailable";
  if (matchingComparisons.some(({ usedInRiskScore }) => usedInRiskScore === true)) {
    return "Used in risk score";
  }
  if (matchingComparisons.every(({ usedInRiskScore }) => usedInRiskScore === false)) {
    return "Not used in risk score";
  }
  return "Attribution unavailable";
}

export function getHistoricalCurrencyDescription(candidate) {
  const status = String(candidate.currencyStatus ?? "");
  const normalizedStatus = status.toLowerCase();
  if (
    normalizedStatus.includes("project assumption") &&
    (normalizedStatus.includes("not explicitly documented") ||
      normalizedStatus.includes("undocumented"))
  ) {
    return "Currency not documented. INR is a project assumption for academic demonstration, not verified source currency.";
  }
  if (normalizedStatus.includes("source-documented currency")) {
    return `${candidate.assumedCurrency ?? candidate.currency ?? "Currency"} — source-documented currency.`;
  }
  if (status) return `Currency not documented. ${status}`;
  if (
    !candidate.currency ||
    /currency (unknown|unspecified|undocumented|not documented)/i.test(candidate.unit ?? "")
  ) {
    return "Currency not documented.";
  }
  return `Currency ${candidate.currency}.`;
}

function historicalFinancialCandidates(movie) {
  const financialData = movie?.financialData;
  return [
    financialData?.budget?.tmdb,
    ...(financialData?.budget?.datasetCandidates ?? []),
    ...(financialData?.budget?.fallbackCandidates ?? []),
    financialData?.revenue,
    financialData?.tmdbFinancialEvidence?.gross,
    financialData?.tmdbFinancialEvidence?.budget,
    ...(financialData?.boxOfficeCollections ?? []),
  ].filter((candidate) => candidate && Number.isFinite(candidate.value));
}

function getHistoricalFinancialMovies(analysis) {
  const movies = new Map();
  for (const person of analysis?.tmdbData?.people ?? []) {
    for (const movie of person.films ?? []) {
      if (Number.isSafeInteger(movie?.id)) movies.set(movie.id, movie);
    }
  }
  for (const movie of [
    ...(analysis?.tmdbData?.comparableFilms ?? []),
    ...(analysis?.tmdbData?.productionCompany?.films ?? []),
  ]) {
    if (Number.isSafeInteger(movie?.id)) movies.set(movie.id, movie);
  }
  return [...movies.values()];
}

function hasUndocumentedHistoricalCurrency(analysis) {
  const performanceComparisons =
    analysis?.datasetFinancialAnalysis?.performanceComparisons ?? [];
  const currencyStatuses = [
    analysis?.dataQuality?.currencyAssumption,
    analysis?.datasetFinancialAnalysis?.currencyAssumption,
    ...performanceComparisons.map(({ currencyStatus }) => currencyStatus),
    ...getHistoricalFinancialMovies(analysis).flatMap((movie) =>
      historicalFinancialCandidates(movie).map(({ currencyStatus, unit }) =>
        `${currencyStatus ?? ""} ${unit ?? ""}`,
      ),
    ),
  ].filter((status) => typeof status === "string");
  return currencyStatuses.some((status) =>
    /project assumption|currency (?:unknown|unspecified|undocumented|not documented)/i.test(status),
  );
}

export function getRiskConclusionAndReviewerGuidance(riskAnalysis, application) {
  if (!riskAnalysis) return null;

  const quality = riskAnalysis.dataQuality ?? {};
  const datasetAnalysis = riskAnalysis.datasetFinancialAnalysis ?? {};
  const confidenceScore = Number.isFinite(quality.confidenceScore)
    ? quality.confidenceScore
    : null;
  const confidenceLevel =
    typeof quality.confidenceLevel === "string"
      ? quality.confidenceLevel.toLowerCase()
      : null;
  const financialCoverage = Number.isFinite(quality.financialCoveragePercent)
    ? quality.financialCoveragePercent
    : null;
  const missingCount =
    quality.missingFinancialMovieCount ??
    quality.moviesWithUnavailableFinancialData ??
    datasetAnalysis.moviesWithUnavailableFinancialData ??
    0;
  const conflictCount =
    quality.conflictingFinancialMovieCount ??
    quality.moviesWithConflictingFinancialData ??
    datasetAnalysis.moviesWithConflictingFinancialData ??
    0;
  const historicalMovies = getHistoricalFinancialMovies(riskAnalysis);
  const unverifiedMovieCount = new Set(
    historicalMovies
      .filter((movie) =>
        historicalFinancialCandidates(movie).some(
          ({ verificationStatus }) => verificationStatus !== "verified",
        ),
      )
      .map(({ id }) => id),
  ).size;
  const releaseIsTentative =
    application?.release?.dateCertainty === "tentative" ||
    (application?.reviewFlags ?? []).some(
      ({ code }) => code === "tentative_release_date",
    );
  const category = String(riskAnalysis.riskCategory ?? "unavailable").toLowerCase();
  const score = Number.isFinite(riskAnalysis.riskScore)
    ? `${riskAnalysis.riskScore}/100`
    : "unavailable";
  const assessmentUnavailable =
    riskAnalysis.assessmentStatus === "INSUFFICIENT_DATA" ||
    !Number.isFinite(riskAnalysis.riskScore) ||
    !riskAnalysis.riskCategory;
  const confidenceDescription = confidenceScore === null
    ? "Evidence confidence is unavailable"
    : `Evidence confidence is ${confidenceLevel ?? "unrated"} (${confidenceScore}%)`;
  const coverageDescription = financialCoverage === null
    ? "financial coverage is unavailable"
    : `financial coverage is ${financialCoverage}%${financialCoverage < 50 ? " (limited)" : ""}`;
  const evidenceFindings = [];
  if (missingCount > 0) {
    evidenceFindings.push(`financial evidence is missing for ${missingCount} historical movie(s)`);
  }
  if (unverifiedMovieCount > 0) {
    evidenceFindings.push(`financial evidence for ${unverifiedMovieCount} historical movie(s) remains unverified`);
  }
  if (conflictCount > 0) {
    evidenceFindings.push(`${conflictCount} unresolved financial conflict(s) remain`);
  }
  if (releaseIsTentative) evidenceFindings.push("the proposed release date is tentative");

  const conclusion = [
    assessmentUnavailable
      ? "Insufficient Data — Risk Not Assessed. Risk score is not available."
      : `The application has a ${category} indicative risk score (${score}).`,
    `${confidenceDescription} and ${coverageDescription}.`,
    ...(evidenceFindings.length
      ? [`${evidenceFindings.join("; ")}.`]
      : []),
    "Treat this assessment as decision support; verify material evidence before making an underwriting decision.",
  ].join(" ");

  const reviewerActions = [];
  if (assessmentUnavailable) {
    reviewerActions.push("Confirm relevant TMDB identities and request usable historical financial evidence before assessing risk.");
  }
  if (riskAnalysis.directorExperienceStatus === "UNKNOWN") {
    reviewerActions.push("Confirm whether the director has prior released feature-film experience; unknown experience is not scored as poor performance.");
  }
  if (conflictCount > 0) {
    reviewerActions.push("Investigate financial conflicts and retain the source figures separately until resolved.");
  }
  if (missingCount > 0) {
    reviewerActions.push("Request or verify missing historical financial evidence; do not treat missing values as zero.");
  }
  if (releaseIsTentative) {
    reviewerActions.push("Confirm the tentative release date and review the supporting release schedule.");
  }
  if (hasUndocumentedHistoricalCurrency(riskAnalysis)) {
    reviewerActions.push("Review source currency where undocumented; distinguish any project INR assumption from verified source currency.");
  }
  if (reviewerActions.length === 0) {
    reviewerActions.push("Review the available evidence and document any remaining assumptions before underwriting.");
  }

  return {
    conclusion,
    reviewerActions,
    confidenceLevel,
    missingCount,
    unverifiedMovieCount,
    conflictCount,
    releaseIsTentative,
  };
}

export function summarizeHistoricalPerformance(analysis, movies) {
  const collectionEntries = movies.filter(
    ({ boxOfficeCollection, boxOfficeCollectionCurrency }) =>
      Number.isFinite(boxOfficeCollection) &&
      typeof boxOfficeCollectionCurrency === "string" &&
      boxOfficeCollectionCurrency.trim(),
  );
  const collectionCurrencies = new Set(
    collectionEntries.map(({ boxOfficeCollectionCurrency }) =>
      boxOfficeCollectionCurrency.trim().toUpperCase(),
    ),
  );
  const comparableCollectionData =
    collectionEntries.length === movies.length &&
    movies.length > 0 &&
    collectionCurrencies.size === 1;
  const totalReportedCollection = comparableCollectionData
    ? collectionEntries.reduce(
        (total, { boxOfficeCollection }) => total + boxOfficeCollection,
        0,
      )
    : null;
  const factorTrends = (analysis?.factorBreakdown ?? [])
    .filter(({ available }) => available)
    .map((factor) => ({
      ...factor,
      trend:
        factor.score <= 30
          ? "Stronger historical signal"
          : factor.score >= 80
            ? "Weaker historical signal"
            : "Mixed historical signal",
    }));

  return {
    movieCount: movies.length,
    totalReportedCollection,
    averageReportedCollection:
      comparableCollectionData ? totalReportedCollection / movies.length : null,
    collectionCurrency: comparableCollectionData
      ? [...collectionCurrencies][0]
      : null,
    strongPerformances: factorTrends.filter(
      ({ trend }) => trend === "Stronger historical signal",
    ),
    weakPerformances: factorTrends.filter(
      ({ trend }) => trend === "Weaker historical signal",
    ),
    factorTrends,
  };
}

export function formatReportedAmount(value) {
  return Number.isFinite(value) && value >= 0
    ? value.toLocaleString("en-US")
    : "Not available";
}
