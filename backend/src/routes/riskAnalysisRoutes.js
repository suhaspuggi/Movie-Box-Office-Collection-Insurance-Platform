import mongoose from "mongoose";
import HistoricalFilm from "../models/HistoricalFilm.js";
import {
  analyzeCommercialFilmRisk,
  analyzeFilmFinancials,
  compareHistoricalFilms,
} from "../riskAnalysis.js";
import {
  analyzeHistoricalDatasetFinancials,
  buildHistoricalFinancialData,
  unavailableMovieFinancialData,
} from "../movieFinancialDataService.js";
import {
  getHistoricalCutoffYear,
  isEligibleHistoricalMovie,
} from "../historicalMovieEligibility.js";
import { boxOfficeConfig } from "../../../frontend/src/coverageData.js";

const riskAnalysisPath = "/api/risk-analysis";
const financialInputFields = new Set([
  "productionBudget",
  "budgetCurrency",
  "eligibleRevenue",
  "revenueCurrency",
  "revenueVerificationStatus",
  "revenueSource",
  "language",
  "genres",
]);

function sendInvalid(sendJson, response, error, details) {
  sendJson(response, 400, {
    error,
    ...(details ? { details } : {}),
  });
}

function validateFinancialInput(body) {
  const errors = [];
  for (const key of Object.keys(body)) {
    if (!financialInputFields.has(key)) {
      errors.push(`Unsupported field: ${key}.`);
    }
  }
  for (const key of ["productionBudget", "eligibleRevenue"]) {
    if (
      body[key] !== undefined &&
      (typeof body[key] !== "number" || !Number.isFinite(body[key]) || body[key] < 0)
    ) {
      errors.push(`${key} must be a finite non-negative number.`);
    }
  }
  for (const key of ["budgetCurrency", "revenueCurrency", "revenueSource", "language"]) {
    if (body[key] !== undefined && typeof body[key] !== "string") {
      errors.push(`${key} must be a string.`);
    }
  }
  if (
    body.revenueVerificationStatus !== undefined &&
    !["unverified", "verified", "rejected"].includes(body.revenueVerificationStatus)
  ) {
    errors.push("revenueVerificationStatus must be unverified, verified, or rejected.");
  }
  if (
    body.genres !== undefined &&
    (!Array.isArray(body.genres) || body.genres.some((genre) => typeof genre !== "string"))
  ) {
    errors.push("genres must be an array of strings.");
  }
  return errors;
}

function plainFilm(film) {
  return typeof film.toObject === "function" ? film.toObject() : film;
}

function positiveTmdbId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function validateCommercialRiskInput(value) {
  const errors = [];
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return ["commercialRisk must be an object."];
  }
  const allowedKeys = new Set([
    "applicationId",
    "directorExperienceStatus",
    "people",
    "comparableMovieIds",
    "productionCompany",
  ]);
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) errors.push(`Unsupported commercial risk field: ${key}.`);
  }
  if (
    typeof value.applicationId !== "string" ||
    !value.applicationId.trim() ||
    value.applicationId.length > 80
  ) {
    errors.push("A valid application ID is required.");
  }
  if (
    value.directorExperienceStatus !== undefined &&
    !["DEBUT", "EXPERIENCED", "UNKNOWN"].includes(value.directorExperienceStatus)
  ) {
    errors.push("Director experience status must be DEBUT, EXPERIENCED, or UNKNOWN.");
  }

  if (!Array.isArray(value.people) || value.people.length > 6) {
    errors.push("Provide no more than 6 confirmed people.");
  } else {
    const roleCounts = { director: 0, producer: 0, cast: 0 };
    for (const person of value.people) {
      if (person === null || typeof person !== "object" || Array.isArray(person)) {
        errors.push("Each person must be an object.");
        continue;
      }
      if (!["director", "producer", "cast"].includes(person.role)) {
        errors.push("Person role must be director, producer, or cast.");
      } else {
        roleCounts[person.role] += 1;
      }
      if (typeof person.name !== "string" || !person.name.trim()) {
        errors.push("Each person must include a name.");
      }
      if (!positiveTmdbId(person.tmdbPersonId)) {
        errors.push("Each person must include a valid TMDB person ID.");
      }
      if (person.confirmed !== true) {
        errors.push("Each TMDB person match must be confirmed by a reviewer.");
      }
    }
    if (roleCounts.director > 1 || roleCounts.producer > 2 || roleCounts.cast > 3) {
      errors.push("Provide no more than 1 director, 2 producers, and 3 cast members.");
    }
  }

  const comparableMovieIds = value.comparableMovieIds ?? [];
  if (!Array.isArray(comparableMovieIds) || comparableMovieIds.length > 5) {
    errors.push("Provide no more than 5 confirmed comparable films.");
  } else {
    if (comparableMovieIds.some((id) => !positiveTmdbId(id))) {
      errors.push("Comparable film IDs must be positive whole numbers.");
    }
    if (new Set(comparableMovieIds).size !== comparableMovieIds.length) {
      errors.push("Comparable film IDs must be unique.");
    }
  }
  if (value.productionCompany !== undefined) {
    const company = value.productionCompany;
    if (company === null || typeof company !== "object" || Array.isArray(company)) {
      errors.push("Production company match must be an object.");
    } else {
      if (typeof company.name !== "string" || !company.name.trim()) {
        errors.push("Production company match must include a name.");
      }
      if (!positiveTmdbId(company.tmdbCompanyId)) {
        errors.push("Production company match must include a valid TMDB company ID.");
      }
      if (company.confirmed !== true) {
        errors.push("The TMDB production company match must be confirmed by a reviewer.");
      }
    }
  }
  return errors;
}

function validatePeopleAgainstApplication(people, application) {
  const savedFilm = application.film ?? {};
  const namesByRole = {
    director: [savedFilm.directorName].filter(Boolean),
    producer: savedFilm.producerNames ?? [],
    cast: savedFilm.castNames ?? [],
  };
  const errors = [];
  for (const person of people) {
    const savedNames = namesByRole[person.role] ?? [];
    if (
      !savedNames.some(
        (name) =>
          typeof name === "string" &&
          name.trim().toLocaleLowerCase() === person.name.trim().toLocaleLowerCase(),
      )
    ) {
      errors.push(
        `Confirmed ${person.role} name must match a name saved on this application.`,
      );
    }
  }
  return errors;
}

function validateCompanyAgainstApplication(company, application) {
  const savedName = application.film?.productionCompany;
  return !company || (
    typeof savedName === "string" &&
    savedName.trim().toLocaleLowerCase() === company.name.trim().toLocaleLowerCase()
  );
}

function isValidCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function isReleasedMovieDate(value, today = new Date().toISOString().slice(0, 10)) {
  return isValidCalendarDate(value) && value <= today;
}

function isFutureApplicationReleaseDate(
  value,
  today = new Date().toISOString().slice(0, 10),
) {
  return isValidCalendarDate(value) && value > today;
}

function roleCredits(credits, role) {
  if (role === "cast") return credits.cast;
  const expected = role === "director"
    ? { department: "directing", job: "director" }
    : { department: "production", job: "producer" };
  return credits.crew.filter(
    (credit) =>
      (credit.department ?? "").trim().toLocaleLowerCase() === expected.department &&
      (credit.job ?? "").trim().toLocaleLowerCase() === expected.job,
  );
}

function recentCreditIds(credits, role, cutoffYear) {
  return roleCredits(credits ?? { cast: [], crew: [] }, role)
    .filter(
      (credit) =>
        positiveTmdbId(credit.id) &&
        isReleasedMovieDate(credit.releaseDate) &&
        isEligibleHistoricalMovie(credit, cutoffYear),
    )
    .sort((left, right) => right.releaseDate.localeCompare(left.releaseDate))
    .map(({ id }) => id)
    .filter((id, index, ids) => ids.indexOf(id) === index)
    .slice(0, 3);
}

function applicationCompleteness(application) {
  const film = application.film ?? {};
  const streams = Array.isArray(application.revenueStreams)
    ? application.revenueStreams
    : [];
  const evidenceReferences = streams
    .filter(
      (stream) =>
        stream.classification === "contracted" &&
        boxOfficeConfig.calculation.eligibleRevenueCategories.includes(stream.category) &&
        stream.currency === boxOfficeConfig.calculation.currency &&
        stream.acceptanceStatus === "accepted" &&
        stream.verificationStatus === "verified" &&
        typeof stream.evidenceReference === "string" &&
        stream.evidenceReference.trim(),
    )
    .map((stream) => stream.evidenceReference.trim());
  const hasText = (value) => typeof value === "string" && Boolean(value.trim());
  const fields = [
    { key: "title", label: "Insured film title", present: hasText(film.title) },
    { key: "director", label: "Director", present: hasText(film.directorName) },
    { key: "producers", label: "Producer", present: Array.isArray(film.producerNames) && film.producerNames.length > 0 },
    { key: "cast", label: "Key cast", present: Array.isArray(film.castNames) && film.castNames.length > 0 },
    { key: "productionCompany", label: "Film production company", present: hasText(film.productionCompany) },
    { key: "productionBudget", label: "Declared production budget", present: Number.isSafeInteger(film.productionBudgetRupees) && film.productionBudgetRupees > 0 },
    { key: "proposedReleaseDate", label: "Proposed release date", present: isFutureApplicationReleaseDate(application.release?.theatricalDate) },
    { key: "territory", label: "Release territory", present: hasText(film.territory) },
    { key: "revenueRights", label: "Revenue rights", present: streams.length > 0 },
    { key: "verifiedRevenueEvidence", label: "Accepted and verified eligible-revenue evidence", present: evidenceReferences.length > 0 },
  ];
  return {
    fields,
    presentCount: fields.filter(({ present }) => present).length,
    totalCount: fields.length,
    missingInformation: fields
      .filter(({ present }) => !present)
      .map(({ label }) => `${label} is missing or not complete on the saved application; request or review this information before relying on it.`),
  };
}

function savedApplicationFinancialAssessment(application) {
  const calculation = boxOfficeConfig.calculation;
  const evidenceReferences = (application.revenueStreams ?? [])
    .filter(
      (stream) =>
        stream.classification === "contracted" &&
        calculation.eligibleRevenueCategories.includes(stream.category) &&
        stream.currency === calculation.currency &&
        stream.acceptanceStatus === "accepted" &&
        stream.verificationStatus === "verified" &&
        typeof stream.evidenceReference === "string" &&
        stream.evidenceReference.trim(),
    )
    .map((stream) => stream.evidenceReference.trim());
  const hasVerifiedEligibleRevenue =
    Number.isSafeInteger(application.verifiedEligibleRevenueRupees) &&
    application.verifiedEligibleRevenueRupees >= 0 &&
    evidenceReferences.length > 0;
  const analysis = analyzeFilmFinancials({
    productionBudget: application.film?.productionBudgetRupees,
    budgetCurrency: calculation.currency,
    eligibleRevenue: hasVerifiedEligibleRevenue
      ? application.verifiedEligibleRevenueRupees
      : undefined,
    revenueCurrency: hasVerifiedEligibleRevenue ? calculation.currency : undefined,
    revenueVerificationStatus: hasVerifiedEligibleRevenue ? "verified" : "unverified",
    revenueSource: evidenceReferences.join("; "),
  });
  return {
    ...analysis,
    productionBudget: {
      amount: application.film?.productionBudgetRupees ?? null,
      currency: calculation.currency,
      sourceStatus: "applicant_declared_unverified",
    },
    revenueEvidenceReferences: evidenceReferences,
  };
}

async function analyzeCommercialInput(
  input,
  application,
  service,
  analyze,
  financialDataService,
  historicalCutoffYear,
) {
  const personCreditIds = await Promise.all(
    input.people.map(async (person) => ({
      person,
      movieIds: recentCreditIds(
        await service.getPersonMovieCredits(person.tmdbPersonId),
        person.role,
        historicalCutoffYear,
      ),
    })),
  );
  const requestedMovieIds = [
    ...input.comparableMovieIds,
    ...personCreditIds.flatMap(({ movieIds }) => movieIds),
  ].filter((id, index, ids) => ids.indexOf(id) === index);
  const movies = await Promise.all(
    requestedMovieIds.map(async (id) => [id, await service.getMovieDetails(id)]),
  );
  const moviesById = new Map(movies);
  let productionCompany;
  if (input.productionCompany) {
    const companyCredits = await service.getCompanyMovies(
      input.productionCompany.tmdbCompanyId,
    );
    const companyMovieIds = companyCredits
      .filter(
        (credit) =>
          positiveTmdbId(credit.id) &&
          isReleasedMovieDate(credit.releaseDate) &&
          isEligibleHistoricalMovie(credit, historicalCutoffYear),
      )
      .sort((left, right) => right.releaseDate.localeCompare(left.releaseDate))
      .map(({ id }) => id)
      .filter((id, index, ids) => ids.indexOf(id) === index)
      .slice(0, 3);
    const companyMovies = await Promise.all(
      companyMovieIds.map(async (id) => [id, await service.getMovieDetails(id)]),
    );
    for (const [id, movie] of companyMovies) {
      if (
        isReleasedMovieDate(movie.releaseDate) &&
        isEligibleHistoricalMovie(movie, historicalCutoffYear)
      ) moviesById.set(id, movie);
    }
    productionCompany = {
      name: input.productionCompany.name.trim(),
      tmdbCompanyId: input.productionCompany.tmdbCompanyId,
      films: companyMovieIds
        .map((id) => moviesById.get(id))
        .filter((movie) =>
          movie &&
          isReleasedMovieDate(movie.releaseDate) &&
          isEligibleHistoricalMovie(movie, historicalCutoffYear),
        ),
    };
  }
  const people = personCreditIds.map(({ person, movieIds }) => ({
    role: person.role,
    name: person.name.trim(),
    tmdbPersonId: person.tmdbPersonId,
    films: movieIds
      .map((id) => moviesById.get(id))
      .filter((movie) =>
        movie &&
        isReleasedMovieDate(movie.releaseDate) &&
        isEligibleHistoricalMovie(movie, historicalCutoffYear),
      ),
  }));
  const comparableFilms = input.comparableMovieIds
    .map((id) => moviesById.get(id))
    .filter((movie) =>
      movie &&
      isReleasedMovieDate(movie.releaseDate) &&
      isEligibleHistoricalMovie(movie, historicalCutoffYear),
    );
  const insuredFilm = {
    title: application.film.title,
    productionCompany: application.film.productionCompany ?? "",
    productionBudgetRupees: application.film.productionBudgetRupees,
    language: application.film.language,
    genre: application.film.genre,
    productionStatus: application.film.productionStatus,
    releaseDate: application.release.theatricalDate,
    territory: application.film.territory,
    directorName: application.film.directorName ?? "",
    producerNames: application.film.producerNames ?? [],
    castNames: application.film.castNames ?? [],
    revenueRights: (application.revenueStreams ?? []).map((stream) => ({
      category: stream.category,
      classification: stream.classification,
      currency: stream.currency,
      declaredNetProducerRevenue: stream.declaredNetProducerRevenue ?? null,
      acceptanceStatus: stream.acceptanceStatus,
      verificationStatus: stream.verificationStatus,
      evidenceReference: stream.evidenceReference ?? "",
    })),
  };
  const enrichedHistoricalData = await attachHistoricalFinancialData({
    tmdbData: {
      people,
      comparableFilms,
      productionCompany: productionCompany ?? null,
      dataSource: "TMDB",
      financialDataWarning:
        "TMDB fields are provider-reported and unverified. Missing values are unavailable, not zero; revenue is not verified eligible theatrical revenue.",
    },
  }, financialDataService);
  const tmdbData = enrichedHistoricalData.tmdbData;
  const datasetFinancialAnalysis = analyzeHistoricalDatasetFinancials(tmdbData, {
    cutoffYear: historicalCutoffYear,
  });
  const analysis = analyze({
    film: insuredFilm,
    people: tmdbData.people,
    comparableFilms: tmdbData.comparableFilms,
    productionCompany: tmdbData.productionCompany,
    financialEvidenceSummary: datasetFinancialAnalysis,
    historicalCutoffYear,
    applicationReviewFlags: application.reviewFlags ?? [],
    directorExperienceStatus: input.directorExperienceStatus ?? "UNKNOWN",
  });
  const scoredComparisons = (analysis.factorBreakdown ?? []).flatMap((factor) =>
    (factor.financialComparisons ?? []).map((comparison) => ({
      ...comparison,
      factorKey: factor.key,
    })),
  );
  const annotatedComparisons =
    datasetFinancialAnalysis.performanceComparisons.map((comparison) => {
      const matchingFactors = scoredComparisons.filter((scored) =>
        scored.movieId === comparison.movieId &&
        scored.metric === comparison.metric &&
        scored.sourceId === comparison.sourceId &&
        scored.rowNumber === comparison.rowNumber,
      );
      return {
        ...comparison,
        usedInRiskScore: matchingFactors.length > 0,
        factorKeys: [...new Set(matchingFactors.map(({ factorKey }) => factorKey))],
        riskScore: matchingFactors[0]?.score ?? null,
      };
    });
  datasetFinancialAnalysis.performanceComparisons.splice(
    0,
    datasetFinancialAnalysis.performanceComparisons.length,
    ...annotatedComparisons,
  );
  datasetFinancialAnalysis.scoredComparisonCount =
    annotatedComparisons.filter(({ usedInRiskScore }) => usedInRiskScore).length;
  datasetFinancialAnalysis.usedInRiskScore =
    datasetFinancialAnalysis.scoredComparisonCount > 0;
  analysis.dataQuality.usedInRiskScore = datasetFinancialAnalysis.usedInRiskScore;
  analysis.dataQuality.scoredComparisonCount =
    datasetFinancialAnalysis.scoredComparisonCount;
  return {
    ...analysis,
    assessmentTimestamp: new Date().toISOString(),
    applicationId: application.id,
    confirmedPersonMatches: input.people.map(({ role, name, tmdbPersonId }) => ({
      role,
      applicantSuppliedName: name.trim(),
      tmdbPersonId,
    })),
    confirmedComparableMovieIds: [...input.comparableMovieIds],
    confirmedProductionCompanyMatch: input.productionCompany
      ? {
          name: input.productionCompany.name.trim(),
          tmdbCompanyId: input.productionCompany.tmdbCompanyId,
        }
      : null,
    applicationReviewFlags: application.reviewFlags ?? [],
    insuredFilm,
    applicationCompleteness: applicationCompleteness(application),
    financialAssessment: savedApplicationFinancialAssessment(application),
    datasetFinancialAnalysis,
    tmdbData,
    historicalCutoffYear,
  };
}

async function attachHistoricalFinancialData(result, financialDataService) {
  const enrichedMovies = new Map();
  async function enrich(movie) {
    if (enrichedMovies.has(movie.id)) return enrichedMovies.get(movie.id);
    const enrichment = (async () => {
      let lookup;
      if (!financialDataService) {
        lookup = unavailableMovieFinancialData();
      } else {
        try {
          lookup = await financialDataService.lookup({
            title: movie.title,
            originalTitle: movie.originalTitle,
            releaseYear: movie.releaseDate.slice(0, 4),
            language: movie.language,
          });
        } catch (error) {
          console.error("Historical financial dataset lookup failed.", error);
          lookup = unavailableMovieFinancialData(
            "Dataset lookup failed; TMDB data remains available.",
          );
        }
      }
      return {
        ...movie,
        financialData: buildHistoricalFinancialData(
          movie,
          lookup,
          lookup.financialConfig,
        ),
      };
    })();
    enrichedMovies.set(movie.id, enrichment);
    return enrichment;
  }

  const enrichList = (films) => Promise.all((films ?? []).map(enrich));
  const [people, comparableFilms, companyFilms] = await Promise.all([
    Promise.all((result.tmdbData.people ?? []).map(async (person) => ({
      ...person,
      films: await enrichList(person.films),
    }))),
    enrichList(result.tmdbData.comparableFilms),
    enrichList(result.tmdbData.productionCompany?.films),
  ]);
  return {
    ...result,
    tmdbData: {
      ...result.tmdbData,
      people,
      comparableFilms,
      productionCompany: result.tmdbData.productionCompany
        ? { ...result.tmdbData.productionCompany, films: companyFilms }
        : null,
    },
  };
}

export async function handleRiskAnalysisRequest(
  request,
  response,
  {
    sendJson,
    readJson,
    authorizeAnalysis,
    FilmModel = HistoricalFilm,
    analyze = analyzeFilmFinancials,
    analyzeCommercial = analyzeCommercialFilmRisk,
    compare = compareHistoricalFilms,
    tmdbService,
    financialDataService,
    loadApplication,
    saveAssessment,
    historicalFilmEnabled = true,
    historicalCutoffYear = getHistoricalCutoffYear(),
  },
) {
  const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
  if (url.pathname !== riskAnalysisPath) return false;
  if (request.method !== "POST") {
    sendJson(response, 405, { error: "Method not allowed." }, { Allow: "POST" });
    return true;
  }
  if (!authorizeAnalysis(request, response)) return true;

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    if (Number.isInteger(error?.status)) {
      sendJson(response, error.status, { error: error.message });
    } else {
      sendInvalid(sendJson, response, "Request body must contain valid JSON.");
    }
    return true;
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    sendInvalid(sendJson, response, "Request body must be a JSON object.");
    return true;
  }

  if (Object.hasOwn(body, "commercialRisk")) {
    if (Object.keys(body).length !== 1) {
      sendInvalid(sendJson, response, "Provide only commercialRisk for a commercial assessment.");
      return true;
    }
    const errors = validateCommercialRiskInput(body.commercialRisk);
    if (errors.length > 0) {
      sendInvalid(sendJson, response, "Commercial risk input is invalid.", errors);
      return true;
    }
    if (!loadApplication) {
      sendJson(response, 503, { error: "Application risk assessment is unavailable." });
      return true;
    }
    if (!saveAssessment) {
      sendJson(response, 503, { error: "Risk assessment persistence is unavailable." });
      return true;
    }
    const application = loadApplication(body.commercialRisk.applicationId);
    if (!application) {
      sendJson(response, 404, { error: "Box Office application not found." });
      return true;
    }
    const personErrors = validatePeopleAgainstApplication(
      body.commercialRisk.people,
      application,
    );
    if (personErrors.length > 0) {
      sendInvalid(sendJson, response, "Commercial risk input is invalid.", personErrors);
      return true;
    }
    if (!validateCompanyAgainstApplication(
      body.commercialRisk.productionCompany,
      application,
    )) {
      sendInvalid(sendJson, response, "Commercial risk input is invalid.", [
        "Confirmed production company name must match the name saved on this application.",
      ]);
      return true;
    }
    if (!isFutureApplicationReleaseDate(application.release?.theatricalDate)) {
      sendJson(response, 422, {
        error: "The insured application must have a valid future proposed release date.",
      });
      return true;
    }
    if (
      !Number.isSafeInteger(application.film?.productionBudgetRupees) ||
      application.film.productionBudgetRupees <= 0
    ) {
      sendJson(response, 422, {
        error: "The saved application does not contain a valid production budget.",
      });
      return true;
    }
    if (!tmdbService) {
      sendJson(response, 503, { error: "TMDB integration is not configured." });
      return true;
    }
    let result;
    try {
      result = await analyzeCommercialInput(
        body.commercialRisk,
        application,
        tmdbService,
        analyzeCommercial,
        financialDataService,
        historicalCutoffYear,
      );
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 502;
      sendJson(response, status, {
        error:
          status === 429
            ? "TMDB rate limit reached. Try again later."
            : "Commercial risk assessment could not retrieve TMDB data.",
      });
      return true;
    }
    try {
      result.savedAssessment = await saveAssessment(
        application,
        result,
        request,
      );
    } catch (error) {
      console.error("Commercial risk assessment could not be saved.", error);
      sendJson(response, 500, {
        error: "Risk assessment completed but could not be saved. Try again.",
      });
      return true;
    }
    sendJson(response, 200, result);
    return true;
  }

  const hasFilmId = Object.hasOwn(body, "historicalFilmId");
  if (hasFilmId) {
    if (!historicalFilmEnabled) {
      sendJson(response, 503, {
        error: "Stored historical-film analysis requires CINESHIELD_STORAGE_MODE=mongodb.",
      });
      return true;
    }
    if (Object.keys(body).length !== 1 || typeof body.historicalFilmId !== "string") {
      sendInvalid(sendJson, response, "Provide only a historicalFilmId when analyzing a stored film.");
      return true;
    }
    if (!mongoose.isObjectIdOrHexString(body.historicalFilmId)) {
      sendInvalid(sendJson, response, "historicalFilmId must be a valid MongoDB ObjectId.");
      return true;
    }

    try {
      const film = await FilmModel.findById(body.historicalFilmId);
      if (!film) {
        sendJson(response, 404, { error: "Historical film not found." });
        return true;
      }
      const data = plainFilm(film);
      const result = analyze(data);
      let comparisons = {
        status: "insufficient_comparables",
        reasons: ["Historical comparisons are unavailable."],
        comparableFilmCount: 0,
        statistics: null,
      };
      if (result.status === "analyzed") {
        if (
          typeof data.language === "string" &&
          data.language.trim() &&
          Array.isArray(data.genres) &&
          data.genres.length > 0
        ) {
          const candidates = await FilmModel.find({
            revenueVerificationStatus: "verified",
            budgetCurrency: result.metrics.productionBudget.unit,
            revenueCurrency: result.metrics.eligibleRevenue.unit,
          }).lean();
          comparisons = compare(data, candidates);
        } else {
          comparisons = compare(data, []);
        }
      }
      sendJson(response, 200, { ...result, comparisons });
    } catch {
      console.error("Risk analysis database operation failed.");
      sendJson(response, 500, { error: "Risk analysis could not be completed." });
    }
    return true;
  }

  const inputErrors = validateFinancialInput(body);
  if (inputErrors.length > 0) {
    sendInvalid(sendJson, response, "Risk-analysis input is invalid.", inputErrors);
    return true;
  }
  const result = analyze(body);
  sendJson(response, 200, {
    ...result,
    comparisons: {
      status: "not_requested",
      reasons: ["Historical comparison requires a stored historicalFilmId."],
      comparableFilmCount: 0,
      statistics: null,
    },
  });
  return true;
}
