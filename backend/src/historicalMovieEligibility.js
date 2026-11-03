export const DEFAULT_HISTORICAL_CUTOFF_YEAR = 2025;

export function getHistoricalCutoffYear(
  value = process.env.CINESHIELD_HISTORICAL_CUTOFF_YEAR,
) {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_HISTORICAL_CUTOFF_YEAR;
  }
  const year = Number(value);
  if (!Number.isSafeInteger(year) || year < 1800 || year > 9999) {
    throw new TypeError("Historical movie cutoff year must be a four-digit year.");
  }
  return year;
}

export function isEligibleHistoricalMovie(
  movie,
  cutoffYear = getHistoricalCutoffYear(),
) {
  const releaseDate = movie?.releaseDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate ?? "")) return false;
  const parsedDate = new Date(`${releaseDate}T00:00:00.000Z`);
  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== releaseDate
  ) {
    return false;
  }
  return Number(releaseDate.slice(0, 4)) <= cutoffYear;
}

export function filterHistoricalMovieData(
  tmdbData,
  cutoffYear = getHistoricalCutoffYear(),
) {
  return {
    ...tmdbData,
    people: (tmdbData?.people ?? []).map((person) => ({
      ...person,
      films: (person.films ?? []).filter((movie) =>
        isEligibleHistoricalMovie(movie, cutoffYear),
      ),
    })),
    comparableFilms: (tmdbData?.comparableFilms ?? []).filter((movie) =>
      isEligibleHistoricalMovie(movie, cutoffYear),
    ),
    productionCompany: tmdbData?.productionCompany
      ? {
          ...tmdbData.productionCompany,
          films: (tmdbData.productionCompany.films ?? []).filter((movie) =>
            isEligibleHistoricalMovie(movie, cutoffYear),
          ),
        }
      : tmdbData?.productionCompany ?? null,
  };
}
