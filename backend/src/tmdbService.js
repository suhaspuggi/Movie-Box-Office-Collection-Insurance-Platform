const TMDB_API_BASE_URL = "https://api.themoviedb.org/3";
const maximumSearchLength = 120;
const tmdbRequestTimeoutMs = 10000;

export class TmdbError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "TmdbError";
    this.status = status;
  }
}

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TmdbError(`${label} is required.`, 400);
  }
  const normalized = value.trim();
  if (normalized.length > maximumSearchLength) {
    throw new TmdbError(`${label} must be ${maximumSearchLength} characters or fewer.`, 400);
  }
  return normalized;
}

function requiredId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new TmdbError("TMDB ID must be a positive whole number.", 400);
  }
  return id;
}

function searchMovieResult(movie) {
  return {
    id: movie.id,
    title: movie.title ?? "",
    originalTitle: movie.original_title ?? "",
    releaseDate: movie.release_date ?? "",
    language: movie.original_language ?? "",
    overview: movie.overview ?? "",
    genreIds: Array.isArray(movie.genre_ids) ? movie.genre_ids : [],
    popularity: Number.isFinite(movie.popularity) ? movie.popularity : null,
    voteAverage: Number.isFinite(movie.vote_average) ? movie.vote_average : null,
    voteCount: Number.isFinite(movie.vote_count) ? movie.vote_count : null,
    posterPath: movie.poster_path ?? null,
  };
}

function searchPersonResult(person) {
  return {
    id: person.id,
    name: person.name ?? "",
    knownForDepartment: person.known_for_department ?? "",
    knownFor: Array.isArray(person.known_for)
      ? person.known_for.map(searchMovieResult)
      : [],
    popularity: Number.isFinite(person.popularity) ? person.popularity : null,
    profilePath: person.profile_path ?? null,
  };
}

function companyResult(company) {
  return {
    id: company.id,
    name: company.name ?? "",
    originCountry: company.origin_country ?? "",
    logoPath: company.logo_path ?? null,
  };
}

function creditResult(credit) {
  return {
    id: credit.id,
    title: credit.title ?? credit.name ?? "",
    originalTitle: credit.original_title ?? credit.original_name ?? "",
    releaseDate: credit.release_date ?? credit.first_air_date ?? "",
    language: credit.original_language ?? "",
    overview: credit.overview ?? "",
    genreIds: Array.isArray(credit.genre_ids) ? credit.genre_ids : [],
    popularity: Number.isFinite(credit.popularity) ? credit.popularity : null,
    voteAverage: Number.isFinite(credit.vote_average) ? credit.vote_average : null,
    voteCount: Number.isFinite(credit.vote_count) ? credit.vote_count : null,
    department: credit.department ?? "",
    job: credit.job ?? "",
    character: credit.character ?? "",
  };
}

function movieDetailsResult(movie) {
  return {
    id: movie.id,
    title: movie.title ?? "",
    originalTitle: movie.original_title ?? "",
    releaseDate: movie.release_date ?? "",
    language: movie.original_language ?? "",
    overview: movie.overview ?? "",
    genres: Array.isArray(movie.genres)
      ? movie.genres.map(({ id, name }) => ({ id, name }))
      : [],
    budget: Number.isFinite(movie.budget) && movie.budget > 0 ? movie.budget : null,
    revenue: Number.isFinite(movie.revenue) && movie.revenue > 0 ? movie.revenue : null,
    runtime: Number.isFinite(movie.runtime) && movie.runtime > 0 ? movie.runtime : null,
    popularity: Number.isFinite(movie.popularity) ? movie.popularity : null,
    voteAverage: Number.isFinite(movie.vote_average) ? movie.vote_average : null,
    voteCount: Number.isFinite(movie.vote_count) ? movie.vote_count : null,
    productionCountries: Array.isArray(movie.production_countries)
      ? movie.production_countries.map(({ iso_3166_1, name }) => ({
          code: iso_3166_1,
          name,
        }))
      : [],
    productionCompanies: Array.isArray(movie.production_companies)
      ? movie.production_companies.map(companyResult)
      : [],
    dataSource: "TMDB",
    financialDataWarning:
      "TMDB budget and revenue are provider-reported amounts, may be missing or unreliable, and are not verified eligible theatrical revenue. TMDB does not provide a currency on these fields.",
  };
}

export function createTmdbService({
  accessToken = process.env.TMDB_ACCESS_TOKEN,
  fetchImpl = globalThis.fetch,
  baseUrl = TMDB_API_BASE_URL,
} = {}) {
  async function get(path, parameters = {}) {
    if (typeof accessToken !== "string" || !accessToken.trim()) {
      throw new TmdbError("TMDB integration is not configured.", 503);
    }
    if (typeof fetchImpl !== "function") {
      throw new TmdbError("TMDB integration is unavailable.", 503);
    }
    const url = new URL(`${baseUrl}${path}`);
    for (const [key, value] of Object.entries(parameters)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }

    let response;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), tmdbRequestTimeoutMs);
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        signal: controller.signal,
      });
    } catch {
      throw new TmdbError(
        controller.signal.aborted
          ? "TMDB request timed out. Try again later."
          : "Could not connect to TMDB.",
      );
    } finally {
      clearTimeout(timeout);
    }
    if (response.status === 401 || response.status === 403) {
      throw new TmdbError("TMDB rejected the configured access token.", 503);
    }
    if (response.status === 404) {
      throw new TmdbError("TMDB did not find the requested record.", 404);
    }
    if (response.status === 429) {
      throw new TmdbError("TMDB rate limit reached. Try again later.", 429);
    }
    if (!response.ok) {
      throw new TmdbError(`TMDB request failed with status ${response.status}.`);
    }
    try {
      return await response.json();
    } catch {
      throw new TmdbError("TMDB returned an unreadable response.");
    }
  }

  return {
    async searchMovies(query) {
      const result = await get("/search/movie", {
        query: requiredText(query, "Movie search query"),
        include_adult: "false",
      });
      return Array.isArray(result.results)
        ? result.results.map(searchMovieResult)
        : [];
    },

    async searchPeople(query) {
      const result = await get("/search/person", {
        query: requiredText(query, "Person search query"),
        include_adult: "false",
      });
      return Array.isArray(result.results)
        ? result.results.map(searchPersonResult)
        : [];
    },

    async searchCompanies(query) {
      const result = await get("/search/company", {
        query: requiredText(query, "Company search query"),
      });
      return Array.isArray(result.results)
        ? result.results.map(companyResult)
        : [];
    },

    async getCompanyMovies(companyId) {
      const result = await get("/discover/movie", {
        with_companies: String(requiredId(companyId)),
        sort_by: "primary_release_date.desc",
        "release_date.lte": new Date().toISOString().slice(0, 10),
        include_adult: "false",
      });
      return Array.isArray(result.results)
        ? result.results.map(searchMovieResult)
        : [];
    },

    async getPersonMovieCredits(personId) {
      const result = await get(`/person/${requiredId(personId)}/movie_credits`);
      return {
        cast: Array.isArray(result.cast) ? result.cast.map(creditResult) : [],
        crew: Array.isArray(result.crew) ? result.crew.map(creditResult) : [],
      };
    },

    async getMovieDetails(movieId) {
      const result = await get(`/movie/${requiredId(movieId)}`);
      return movieDetailsResult(result);
    },
  };
}
