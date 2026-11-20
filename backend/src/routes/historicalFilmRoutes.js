import mongoose from "mongoose";
import HistoricalFilm from "../models/HistoricalFilm.js";

function validationMessages(error) {
  return Object.values(error.errors ?? {}).map((issue) => {
    if (issue.kind === "required") return `${issue.path} is required.`;
    if (issue.path === "releaseYear" && issue.kind === "min") {
      return "releaseYear must be at least 1888.";
    }
    if (issue.kind === "min") return `${issue.path} must be non-negative.`;
    if (issue.kind === "enum") return `${issue.path} has an unsupported value.`;
    if (issue.path === "releaseYear" && issue.kind === "user defined") {
      return "releaseYear must be a whole number.";
    }
    return `${issue.path} is invalid.`;
  });
}

function storedFilm(film) {
  const record = typeof film.toObject === "function" ? film.toObject() : film;
  const { __v, ...storedRecord } = record;
  return storedRecord;
}

function publicFilm(film) {
  const {
    budgetSource,
    revenueSource,
    evidenceNotes,
    ...publicRecord
  } = storedFilm(film);
  return publicRecord;
}

function respondToError(error, response, sendJson) {
  if (
    error?.name === "ValidationError" ||
    error?.name === "StrictModeError" ||
    error?.name === "CastError"
  ) {
    sendJson(response, 400, {
      error: "Historical film record is invalid.",
      ...(error.name === "ValidationError"
        ? { details: validationMessages(error) }
        : {}),
    });
    return;
  }
  console.error("Historical film database operation failed.");
  sendJson(response, 500, {
    error: "Historical film request could not be completed.",
  });
}

export async function handleHistoricalFilmRequest(
  request,
  response,
  { sendJson, readJson, authorizeCreate, FilmModel = HistoricalFilm, enabled = true },
) {
  const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
  const path = url.pathname;
  const collectionPath = "/api/historical-films";
  const filmMatch = path.match(/^\/api\/historical-films\/([^/]+)$/);
  if (path !== collectionPath && !filmMatch) return false;
  if (!enabled) {
    sendJson(response, 503, {
      error: "Historical film storage requires CINESHIELD_STORAGE_MODE=mongodb.",
    });
    return true;
  }

  if (path === collectionPath && request.method === "GET") {
    try {
      const films = await FilmModel.find().sort({ createdAt: -1 });
      sendJson(response, 200, { films: films.map(publicFilm) });
    } catch (error) {
      respondToError(error, response, sendJson);
    }
    return true;
  }

  if (filmMatch && request.method === "GET") {
    if (!mongoose.isObjectIdOrHexString(filmMatch[1])) {
      sendJson(response, 400, { error: "Historical film ID is invalid." });
      return true;
    }
    try {
      const film = await FilmModel.findById(filmMatch[1]);
      if (!film) {
        sendJson(response, 404, { error: "Historical film not found." });
        return true;
      }
      sendJson(response, 200, { film: publicFilm(film) });
    } catch (error) {
      respondToError(error, response, sendJson);
    }
    return true;
  }

  if (path === collectionPath && request.method === "POST") {
    if (!authorizeCreate(request, response)) return true;
    const body = await readJson(request);
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      sendJson(response, 400, { error: "Request body must be a JSON object." });
      return true;
    }
    try {
      const film = new FilmModel(body);
      await film.save();
      sendJson(response, 201, { film: storedFilm(film) });
    } catch (error) {
      respondToError(error, response, sendJson);
    }
    return true;
  }

  const allow = path === collectionPath ? "GET, POST" : "GET";
  sendJson(
    response,
    405,
    { error: "Method not allowed." },
    { Allow: allow },
  );
  return true;
}
