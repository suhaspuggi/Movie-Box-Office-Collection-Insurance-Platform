import test from "node:test";
import assert from "node:assert/strict";
import { createTmdbService } from "../src/tmdbService.js";

function fakeResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return body;
    },
  };
}

test("TMDB movie search sends Kantara through the backend service", async () => {
  let requestUrl;
  let requestHeaders;
  const service = createTmdbService({
    accessToken: "test-access-token",
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestHeaders = options.headers;
      return fakeResponse(200, {
        results: [{
          id: 123,
          title: "Kantara",
          original_title: "Kantara",
          release_date: "2022-09-30",
          original_language: "kn",
          budget: 0,
          revenue: 0,
        }],
      });
    },
  });

  const movies = await service.searchMovies("Kantara");

  assert.equal(requestUrl.pathname, "/3/search/movie");
  assert.equal(requestUrl.searchParams.get("query"), "Kantara");
  assert.equal(requestHeaders.Authorization, "Bearer test-access-token");
  assert.deepEqual(movies, [{
    id: 123,
    title: "Kantara",
    originalTitle: "Kantara",
    releaseDate: "2022-09-30",
    language: "kn",
    overview: "",
    genreIds: [],
    popularity: null,
    voteAverage: null,
    voteCount: null,
    posterPath: null,
  }]);
});

test("TMDB service normalizes people, movie credits and missing financial data", async () => {
  const service = createTmdbService({
    accessToken: "test-access-token",
    fetchImpl: async (url) => {
      if (url.pathname.endsWith("/movie_credits")) {
        return fakeResponse(200, {
          cast: [{ id: 2, title: "Film A", character: "Lead" }],
          crew: [{ id: 3, title: "Film B", department: "Directing" }],
        });
      }
      if (url.pathname.endsWith("/search/person")) {
        return fakeResponse(200, {
          results: [{ id: 1, name: "Example Person", known_for_department: "Acting" }],
        });
      }
      return fakeResponse(200, {
        id: 2,
        title: "Film A",
        budget: 0,
        revenue: 500,
        genres: [{ id: 18, name: "Drama" }],
        production_companies: [
          { id: 18, name: "Example Films", origin_country: "IN", logo_path: "/logo.png" },
        ],
      });
    },
  });

  assert.equal((await service.searchPeople("Example Person"))[0].id, 1);
  assert.equal((await service.getPersonMovieCredits(1)).cast[0].character, "Lead");
  const movie = await service.getMovieDetails(2);
  assert.equal(movie.budget, null);
  assert.equal(movie.revenue, 500);
  assert.equal(movie.dataSource, "TMDB");
  assert.deepEqual(movie.productionCompanies, [{
    id: 18,
    name: "Example Films",
    originCountry: "IN",
    logoPath: "/logo.png",
  }]);
  assert.match(movie.financialDataWarning, /not verified eligible theatrical revenue/);
});

test("TMDB company search and filmography use company search and movie discovery", async () => {
  const requests = [];
  const service = createTmdbService({
    accessToken: "test-access-token",
    fetchImpl: async (url) => {
      requests.push(url);
      if (url.pathname.endsWith("/search/company")) {
        return fakeResponse(200, {
          results: [{ id: 17, name: "Example Films", origin_country: "IN" }],
        });
      }
      return fakeResponse(200, {
        results: [{
          id: 21,
          title: "Released Film",
          release_date: "2020-01-01",
          original_language: "hi",
        }],
      });
    },
  });

  assert.deepEqual(await service.searchCompanies("Example Films"), [{
    id: 17,
    name: "Example Films",
    originCountry: "IN",
    logoPath: null,
  }]);
  const movies = await service.getCompanyMovies(17);
  assert.equal(movies[0].title, "Released Film");
  assert.equal(requests[0].pathname, "/3/search/company");
  assert.equal(requests[0].searchParams.get("query"), "Example Films");
  assert.equal(requests[1].pathname, "/3/discover/movie");
  assert.equal(requests[1].searchParams.get("with_companies"), "17");
  assert.equal(requests[1].searchParams.get("sort_by"), "primary_release_date.desc");
  assert.ok(requests[1].searchParams.get("release_date.lte"));
});

test("TMDB service reports missing configuration, invalid IDs and upstream failures safely", async () => {
  const unconfigured = createTmdbService({ accessToken: "" });
  await assert.rejects(unconfigured.searchMovies("Kantara"), { status: 503 });

  const service = createTmdbService({
    accessToken: "test-access-token",
    fetchImpl: async () => fakeResponse(401, { message: "private token details" }),
  });
  await assert.rejects(service.searchMovies("Kantara"), {
    status: 503,
    message: "TMDB rejected the configured access token.",
  });
  await assert.rejects(service.getPersonMovieCredits("not-an-id"), {
    status: 400,
  });
  await assert.rejects(
    createTmdbService({
      accessToken: "test-access-token",
      fetchImpl: async () => fakeResponse(404, {}),
    }).getMovieDetails(123),
    { status: 404 },
  );
  await assert.rejects(
    createTmdbService({
      accessToken: "test-access-token",
      fetchImpl: async () => fakeResponse(429, {}),
    }).searchMovies("Kantara"),
    { status: 429 },
  );
});

test("TMDB search returns an empty list when the provider has no results", async () => {
  const service = createTmdbService({
    accessToken: "test-access-token",
    fetchImpl: async () => fakeResponse(200, {}),
  });
  assert.deepEqual(await service.searchMovies("No matching title"), []);
  assert.deepEqual(await service.searchPeople("No matching person"), []);
});
