import { TmdbError } from "../tmdbService.js";

const tmdbPath = "/api/tmdb";

function sendRouteError(sendJson, response, error) {
  const status = Number.isInteger(error?.status) ? error.status : 502;
  const message =
    error instanceof TmdbError
      ? error.message
      : "TMDB request could not be completed.";
  sendJson(response, status, { error: message });
}

export async function handleTmdbRequest(
  request,
  response,
  { sendJson, authorize, service },
) {
  const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
  if (url.pathname !== tmdbPath && !url.pathname.startsWith(`${tmdbPath}/`)) {
    return false;
  }
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "Method not allowed." }, { Allow: "GET" });
    return true;
  }
  if (!authorize(request, response)) return true;

  try {
    if (url.pathname === `${tmdbPath}/movies/search`) {
      const results = await service.searchMovies(url.searchParams.get("query"));
      sendJson(response, 200, { results });
      return true;
    }
    if (url.pathname === `${tmdbPath}/people/search`) {
      const results = await service.searchPeople(url.searchParams.get("query"));
      sendJson(response, 200, { results });
      return true;
    }
    if (url.pathname === `${tmdbPath}/companies/search`) {
      const results = await service.searchCompanies(url.searchParams.get("query"));
      sendJson(response, 200, { results });
      return true;
    }
    const companyMoviesMatch = url.pathname.match(/^\/api\/tmdb\/companies\/(\d+)\/movies$/);
    if (companyMoviesMatch) {
      const results = await service.getCompanyMovies(companyMoviesMatch[1]);
      sendJson(response, 200, { results });
      return true;
    }
    const creditsMatch = url.pathname.match(/^\/api\/tmdb\/people\/(\d+)\/credits$/);
    if (creditsMatch) {
      const credits = await service.getPersonMovieCredits(creditsMatch[1]);
      sendJson(response, 200, credits);
      return true;
    }
    const movieMatch = url.pathname.match(/^\/api\/tmdb\/movies\/(\d+)$/);
    if (movieMatch) {
      const movie = await service.getMovieDetails(movieMatch[1]);
      sendJson(response, 200, { movie });
      return true;
    }
    sendJson(response, 404, { error: "TMDB endpoint not found." });
  } catch (error) {
    sendRouteError(sendJson, response, error);
  }
  return true;
}
