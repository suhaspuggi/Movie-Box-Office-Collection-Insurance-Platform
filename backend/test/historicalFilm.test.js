import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import HistoricalFilm from "../src/models/HistoricalFilm.js";
import { handleHistoricalFilmRequest } from "../src/routes/historicalFilmRoutes.js";

const validFilm = {
  title: "Test Film",
  releaseYear: 2020,
  productionBudget: 1000000,
  dataSource: "manual",
};

function fakeRequest(method, url, body) {
  return {
    method,
    url,
    headers: {
      host: "localhost",
      "content-type": "application/json",
    },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body));
    },
  };
}

function fakeResponse() {
  return {
    status: undefined,
    headers: undefined,
    body: undefined,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = JSON.parse(body);
    },
  };
}

async function callRoute(method, url, body, options = {}) {
  const request = fakeRequest(method, url, body);
  const response = fakeResponse();
  const handled = await handleHistoricalFilmRequest(request, response, {
    sendJson(target, status, payload, headers = {}) {
      target.writeHead(status, headers);
      target.end(JSON.stringify(payload));
    },
    async readJson(input) {
      const chunks = [];
      for await (const chunk of input) chunks.push(chunk);
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    },
    authorizeCreate: options.authorizeCreate ?? (() => true),
    FilmModel: options.FilmModel ?? HistoricalFilm,
  });
  return { handled, response };
}

test("historical film schema validates required fields, numbers and enums", async () => {
  const film = new HistoricalFilm(validFilm);
  await film.validate();
  assert.equal(film.budgetCurrency, "INR");
  assert.equal(film.budgetVerificationStatus, "unverified");
  assert.equal(film.revenueVerificationStatus, "unverified");
  assert.equal(film.eligibleRevenue, undefined);
  assert.equal(Object.hasOwn(film.toObject(), "eligibleRevenue"), false);

  for (const [field, value] of Object.entries({
    title: undefined,
    releaseYear: undefined,
    productionBudget: undefined,
    dataSource: undefined,
  })) {
    await assert.rejects(
      new HistoricalFilm({ ...validFilm, [field]: value }).validate(),
      (error) =>
        error.name === "ValidationError" &&
        Boolean(error.errors[field]),
      `${field} must be required`,
    );
  }
  for (const releaseYear of [1887, 2020.5]) {
    await assert.rejects(
      new HistoricalFilm({ ...validFilm, releaseYear }).validate(),
      (error) =>
        error.name === "ValidationError" &&
        Boolean(error.errors.releaseYear),
    );
  }
  await assert.rejects(
    new HistoricalFilm({ ...validFilm, productionBudget: -1 }).validate(),
    (error) =>
      error.name === "ValidationError" && Boolean(error.errors.productionBudget),
  );
  await assert.rejects(
    new HistoricalFilm({ ...validFilm, eligibleRevenue: -1 }).validate(),
    (error) =>
      error.name === "ValidationError" && Boolean(error.errors.eligibleRevenue),
  );
  await assert.rejects(
    new HistoricalFilm({
      ...validFilm,
      budgetVerificationStatus: "pending",
    }).validate(),
    (error) =>
      error.name === "ValidationError" &&
      Boolean(error.errors.budgetVerificationStatus),
  );
  await assert.rejects(
    new HistoricalFilm({ ...validFilm, dataSource: "unknown" }).validate(),
    (error) => error.name === "ValidationError" && Boolean(error.errors.dataSource),
  );
  await assert.rejects(
    new HistoricalFilm({
      ...validFilm,
      revenueVerificationStatus: "verified",
    }).validate(),
    (error) =>
      error.name === "ValidationError" &&
      Boolean(
        error.errors.eligibleRevenue &&
        error.errors.revenueCurrency &&
        error.errors.revenueSource,
      ),
  );
  for (const missingField of ["eligibleRevenue", "revenueCurrency", "revenueSource"]) {
    const verifiedFilm = {
      ...validFilm,
      eligibleRevenue: 0,
      revenueCurrency: " inr ",
      revenueSource: "Revenue evidence",
      revenueVerificationStatus: "verified",
    };
    delete verifiedFilm[missingField];
    await assert.rejects(
      new HistoricalFilm(verifiedFilm).validate(),
      (error) =>
        error.name === "ValidationError" &&
        Boolean(error.errors[missingField]),
      `${missingField} must be required for verified revenue`,
    );
  }
  const verifiedZero = new HistoricalFilm({
    ...validFilm,
    budgetCurrency: " inr ",
    eligibleRevenue: 0,
    revenueCurrency: " inr ",
    revenueSource: " Revenue evidence ",
    revenueVerificationStatus: "verified",
  });
  await verifiedZero.validate();
  assert.equal(verifiedZero.eligibleRevenue, 0);
  assert.equal(verifiedZero.budgetCurrency, "INR");
  assert.equal(verifiedZero.revenueCurrency, "INR");
  assert.equal(verifiedZero.revenueSource, "Revenue evidence");
  await new HistoricalFilm({
    ...validFilm,
    revenueVerificationStatus: "rejected",
  }).validate();
  assert.throws(
    () => new HistoricalFilm({ ...validFilm, unrecognizedField: "not allowed" }),
    { name: "StrictModeError" },
  );
});

test("historical film routes create, list and retrieve records with safe validation", async () => {
  const originalSave = HistoricalFilm.prototype.save;
  const originalFind = HistoricalFilm.find;
  const originalFindById = HistoricalFilm.findById;
  const films = [];
  HistoricalFilm.prototype.save = async function save() {
    await this.validate();
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
    films.push(this);
    return this;
  };
  HistoricalFilm.find = () => ({
    sort: async () => films,
  });
  HistoricalFilm.findById = async (id) =>
    films.find((film) => film._id.toString() === id) ?? null;

  try {
    const missing = await callRoute("POST", "/api/historical-films", {});
    assert.equal(missing.response.status, 400);
    assert.ok(missing.response.body.details.some((message) => message.includes("title")));

    const negativeBudget = await callRoute("POST", "/api/historical-films", {
      ...validFilm,
      productionBudget: -10,
    });
    assert.equal(negativeBudget.response.status, 400);

    const negativeRevenue = await callRoute("POST", "/api/historical-films", {
      ...validFilm,
      eligibleRevenue: -10,
    });
    assert.equal(negativeRevenue.response.status, 400);

    const invalidStatus = await callRoute("POST", "/api/historical-films", {
      ...validFilm,
      revenueVerificationStatus: "pending",
    });
    assert.equal(invalidStatus.response.status, 400);

    const unknownField = await callRoute("POST", "/api/historical-films", {
      ...validFilm,
      unexpected: true,
    });
    assert.equal(unknownField.response.status, 400);

    const invalidBody = await callRoute("POST", "/api/historical-films", []);
    assert.equal(invalidBody.response.status, 400);

    const created = await callRoute("POST", "/api/historical-films", {
      ...validFilm,
      budgetSource: "Budget evidence",
      evidenceNotes: "Internal evidence note",
    });
    assert.equal(created.response.status, 201);
    assert.equal(created.response.body.film.eligibleRevenue, undefined);
    assert.equal(created.response.body.film.budgetCurrency, "INR");
    assert.equal(created.response.body.film.budgetSource, "Budget evidence");
    assert.equal(created.response.body.film.evidenceNotes, "Internal evidence note");

    const list = await callRoute("GET", "/api/historical-films");
    assert.equal(list.response.status, 200);
    assert.equal(list.response.body.films.length, 1);
    assert.equal(list.response.body.films[0].eligibleRevenue, undefined);
    assert.equal("budgetSource" in list.response.body.films[0], false);
    assert.equal("evidenceNotes" in list.response.body.films[0], false);

    const filmId = created.response.body.film._id;
    const detail = await callRoute("GET", `/api/historical-films/${filmId}`);
    assert.equal(detail.response.status, 200);
    assert.equal(detail.response.body.film.title, validFilm.title);

    const invalidId = await callRoute("GET", "/api/historical-films/not-an-object-id");
    assert.equal(invalidId.response.status, 400);

    const notFound = await callRoute(
      "GET",
      `/api/historical-films/${new mongoose.Types.ObjectId()}`,
    );
    assert.equal(notFound.response.status, 404);

    const forbiddenCreate = await callRoute(
      "POST",
      "/api/historical-films",
      validFilm,
      {
        authorizeCreate: (_request, response) => {
          response.writeHead(403, {});
          response.end(JSON.stringify({ error: "Underwriting access is restricted." }));
          return false;
        },
      },
    );
    assert.equal(forbiddenCreate.response.status, 403);
  } finally {
    HistoricalFilm.prototype.save = originalSave;
    HistoricalFilm.find = originalFind;
    HistoricalFilm.findById = originalFindById;
  }
});
