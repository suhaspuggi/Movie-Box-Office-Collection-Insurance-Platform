import test from "node:test";
import assert from "node:assert/strict";
import { handleTmdbRequest } from "../src/routes/tmdbRoutes.js";

function fakeResponse() {
  return {
    status: null,
    headers: null,
    body: null,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = JSON.parse(body);
    },
  };
}

async function callRoute(url, options = {}) {
  const response = fakeResponse();
  const request = {
    method: options.method ?? "GET",
    url,
    headers: { host: "localhost" },
  };
  const handled = await handleTmdbRequest(request, response, {
    sendJson(target, status, payload, headers = {}) {
      target.writeHead(status, headers);
      target.end(JSON.stringify(payload));
    },
    authorize: options.authorize ?? (() => true),
    service: options.service ?? {
      async searchMovies(query) {
        return [{ id: 1, title: query }];
      },
      async searchPeople(query) {
        return [{ id: 2, name: query }];
      },
      async searchCompanies(query) {
        return [{ id: 3, name: query }];
      },
      async getCompanyMovies(id) {
        return [{ id: Number(id), title: "Company filmography" }];
      },
      async getPersonMovieCredits() {
        return { cast: [], crew: [] };
      },
      async getMovieDetails(id) {
        return { id };
      },
    },
  });
  return { handled, response };
}

test("TMDB routes expose movie/person search, credits and details through the service", async () => {
  const movies = await callRoute("/api/tmdb/movies/search?query=Kantara");
  assert.equal(movies.response.status, 200);
  assert.deepEqual(movies.response.body.results, [{ id: 1, title: "Kantara" }]);

  const people = await callRoute("/api/tmdb/people/search?query=Rishab%20Shetty");
  assert.deepEqual(people.response.body.results, [{ id: 2, name: "Rishab Shetty" }]);
  const companies = await callRoute("/api/tmdb/companies/search?query=Hombale%20Films");
  assert.deepEqual(companies.response.body.results, [{ id: 3, name: "Hombale Films" }]);
  const companyMovies = await callRoute("/api/tmdb/companies/3/movies");
  assert.deepEqual(companyMovies.response.body.results, [
    { id: 3, title: "Company filmography" },
  ]);
  assert.equal((await callRoute("/api/tmdb/people/123/credits")).response.status, 200);
  assert.deepEqual(
    (await callRoute("/api/tmdb/movies/456")).response.body,
    { movie: { id: "456" } },
  );
});

test("TMDB routes require authorization and return safe errors", async () => {
  let serviceCalled = false;
  const forbidden = await callRoute("/api/tmdb/movies/search?query=Kantara", {
    authorize: (_request, response) => {
      response.writeHead(403, {});
      response.end(JSON.stringify({ error: "Reviewer access required." }));
      return false;
    },
    service: {
      async searchMovies() {
        serviceCalled = true;
      },
    },
  });
  assert.equal(forbidden.response.status, 403);
  assert.equal(serviceCalled, false);

  const upstreamFailure = await callRoute("/api/tmdb/movies/search?query=Kantara", {
    service: {
      async searchMovies() {
        throw Object.assign(new Error("private provider details"), { status: 429 });
      },
    },
  });
  assert.equal(upstreamFailure.response.status, 429);
  assert.equal(upstreamFailure.response.body.error, "TMDB request could not be completed.");
});

test("TMDB route rejects unsupported methods and does not intercept unrelated requests", async () => {
  const methodNotAllowed = await callRoute("/api/tmdb/movies/search", { method: "POST" });
  assert.equal(methodNotAllowed.response.status, 405);
  assert.equal(methodNotAllowed.response.headers.Allow, "GET");

  const unrelated = await callRoute("/api/health");
  assert.equal(unrelated.handled, false);
});
