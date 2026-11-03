import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_HISTORICAL_CUTOFF_YEAR,
  filterHistoricalMovieData,
  getHistoricalCutoffYear,
  isEligibleHistoricalMovie,
} from "../src/historicalMovieEligibility.js";

test("2025 movies remain eligible while 2026 and later movies are excluded by default", () => {
  assert.equal(DEFAULT_HISTORICAL_CUTOFF_YEAR, 2025);
  assert.equal(isEligibleHistoricalMovie({ releaseDate: "2025-12-31" }), true);
  assert.equal(isEligibleHistoricalMovie({ releaseDate: "2026-01-01" }), false);
  assert.equal(isEligibleHistoricalMovie({ releaseDate: "2027-01-01" }), false);
  assert.equal(isEligibleHistoricalMovie({ releaseDate: "2025-02-30" }), false);
});

test("cutoff year is configurable", () => {
  assert.equal(getHistoricalCutoffYear("2024"), 2024);
  assert.equal(isEligibleHistoricalMovie({ releaseDate: "2025-01-01" }, 2024), false);
  assert.throws(() => getHistoricalCutoffYear("twenty-five"), /cutoff year/);
});

test("filters every historical evidence list without modifying the insured application data", () => {
  const application = {
    title: "Current insured film",
    releaseDate: "2027-06-15",
  };
  const data = {
    insuredFilm: application,
    people: [
      {
        role: "director",
        films: [
          { id: 1, title: "2025 film", releaseDate: "2025-04-10" },
          { id: 2, title: "2026 film", releaseDate: "2026-04-10" },
        ],
      },
      {
        role: "producer",
        films: [{ id: 3, title: "2026 producer film", releaseDate: "2026-04-10" }],
      },
      {
        role: "cast",
        films: [{ id: 4, title: "2026 cast film", releaseDate: "2026-04-10" }],
      },
    ],
    comparableFilms: [
      { id: 5, title: "2025 comparable", releaseDate: "2025-05-10" },
      { id: 6, title: "2026 comparable", releaseDate: "2026-05-10" },
    ],
    productionCompany: {
      films: [{ id: 7, title: "2026 company film", releaseDate: "2026-06-10" }],
    },
  };

  const filtered = filterHistoricalMovieData(data);
  assert.deepEqual(filtered.people[0].films.map(({ id }) => id), [1]);
  assert.deepEqual(filtered.people[1].films, []);
  assert.deepEqual(filtered.people[2].films, []);
  assert.deepEqual(filtered.comparableFilms.map(({ id }) => id), [5]);
  assert.deepEqual(filtered.productionCompany.films, []);
  assert.equal(filtered.insuredFilm, application);
  assert.deepEqual(application, {
    title: "Current insured film",
    releaseDate: "2027-06-15",
  });
  assert.equal(data.people[0].films.length, 2);
});
