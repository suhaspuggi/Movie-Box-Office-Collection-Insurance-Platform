export function createApplicationRiskAnalysisInput(application, calculation) {
  const productionBudget = application?.film?.productionBudgetRupees;
  if (
    !Number.isSafeInteger(productionBudget) ||
    productionBudget < 0
  ) {
    throw new Error("The saved application does not contain a valid production budget.");
  }
  if (
    typeof calculation?.currency !== "string" ||
    !calculation.currency.trim() ||
    !Array.isArray(calculation.eligibleRevenueCategories)
  ) {
    throw new Error("The Box Office calculation configuration is unavailable.");
  }

  const eligibleRevenue = application.verifiedEligibleRevenueRupees;
  const verifiedEvidenceReferences = (application.revenueStreams ?? [])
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
    Number.isSafeInteger(eligibleRevenue) &&
    eligibleRevenue >= 0 &&
    verifiedEvidenceReferences.length > 0;

  return {
    productionBudget,
    budgetCurrency: calculation.currency,
    revenueVerificationStatus: hasVerifiedEligibleRevenue ? "verified" : "unverified",
    language: application.film.language,
    genres: application.film.genre ? [application.film.genre] : [],
    ...(hasVerifiedEligibleRevenue
      ? {
          eligibleRevenue,
          revenueCurrency: calculation.currency,
          revenueSource: verifiedEvidenceReferences.join("; "),
        }
      : {}),
  };
}

export function createCommercialRiskInput(
  application,
  confirmedPeople,
  comparableFilms,
  confirmedProductionCompany,
  directorExperienceStatus = "UNKNOWN",
) {
  const productionBudgetRupees = application?.film?.productionBudgetRupees;
  if (!Number.isSafeInteger(productionBudgetRupees) || productionBudgetRupees <= 0) {
    throw new Error("The saved application does not contain a valid production budget.");
  }
  if (typeof application.id !== "string" || !application.id.trim()) {
    throw new Error("A saved application ID is required for commercial risk assessment.");
  }
  return {
    commercialRisk: {
      applicationId: application.id,
      directorExperienceStatus,
      people: confirmedPeople.map(({ role, name, tmdbPersonId }) => ({
        role,
        name,
        tmdbPersonId,
        confirmed: true,
      })),
      comparableMovieIds: comparableFilms.map(({ id }) => id),
      ...(confirmedProductionCompany
        ? {
            productionCompany: {
              name: confirmedProductionCompany.name,
              tmdbCompanyId: confirmedProductionCompany.tmdbCompanyId,
              confirmed: true,
            },
          }
        : {}),
    },
  };
}
