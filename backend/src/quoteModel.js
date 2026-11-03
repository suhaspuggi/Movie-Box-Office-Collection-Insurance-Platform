import {
  requiredAcknowledgements,
  deductibleConfig,
  productionExtraExpenseTerms,
  productionPotentialExclusions,
  productionPlans,
  ratingConfig,
  termsVersion,
} from "../../frontend/src/coverageData.js";

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const allowedProductionTypes = new Set(
  Object.keys(ratingConfig.productionTypeFactors),
);
const allowedLocations = new Set(Object.keys(ratingConfig.locationFactors));
const allowedSecurityLevels = new Set(Object.keys(ratingConfig.securityFactors));
const allowedLossHistories = new Set(
  Object.keys(ratingConfig.lossHistoryFactors),
);
const allowedActivities = new Set(Object.keys(ratingConfig.activityFactors));

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function boundedText(value, label, minLength, maxLength, errors) {
  if (
    typeof value !== "string" ||
    value.trim().length < minLength ||
    value.trim().length > maxLength
  ) {
    errors.push(`${label} must be between ${minLength} and ${maxLength} characters.`);
    return "";
  }
  return value.trim();
}

function positiveAmount(value, label, errors, allowZero = false) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < (allowZero ? 0 : 1)
  ) {
    errors.push(`${label} must be a ${allowZero ? "non-negative" : "positive"} whole number of rupees.`);
    return 0;
  }
  return value;
}

function parseDate(value, label, errors) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    errors.push(`${label} must be a valid calendar date.`);
    return null;
  }
  const [year, month, day] = value.split("-").map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    errors.push(`${label} must be a valid calendar date.`);
    return null;
  }
  return timestamp;
}

export function validateProductionQuote(payload, now = new Date()) {
  const errors = [];
  if (!isPlainObject(payload)) {
    return { errors: ["Quote information must be a JSON object."] };
  }

  const plan = productionPlans.find((candidate) => candidate.slug === payload.planSlug);
  if (!plan) errors.push("Select a valid CineShield Production plan.");

  const applicantName = boundedText(
    payload.applicantName,
    "Applicant name",
    2,
    120,
    errors,
  );
  const applicantEmail = boundedText(
    payload.applicantEmail,
    "Applicant email",
    3,
    254,
    errors,
  ).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail)) {
    errors.push("Enter a valid applicant email address.");
  }
  const applicantPhone = boundedText(
    payload.applicantPhone,
    "Applicant phone",
    7,
    24,
    errors,
  );
  const phoneDigits = applicantPhone.replace(/\D/g, "");
  if (
    !/^[+()\d\s.-]+$/.test(applicantPhone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  ) {
    errors.push("Enter a valid applicant phone number.");
  }
  const productionTitle = boundedText(
    payload.productionTitle,
    "Production title",
    2,
    120,
    errors,
  );
  const productionCompany = boundedText(
    payload.productionCompany,
    "Production company",
    2,
    120,
    errors,
  );
  const shootingLocation = boundedText(
    payload.shootingLocation,
    "Shooting location",
    2,
    200,
    errors,
  );
  const securitySummary = boundedText(
    payload.securitySummary,
    "Security and storage information",
    10,
    1000,
    errors,
  );

  const productionBudgetRupees = positiveAmount(
    payload.productionBudgetRupees,
    "Production budget",
    errors,
  );
  const requestedEquipmentLimitRupees = positiveAmount(
    payload.requestedEquipmentLimitRupees,
    "Requested equipment sum insured",
    errors,
  );
  const requestedExtraExpenseLimitRupees = positiveAmount(
    payload.requestedExtraExpenseLimitRupees,
    "Requested extra-expense limit",
    errors,
    true,
  );
  const productionStart = parseDate(
    payload.productionStartDate,
    "Production start date",
    errors,
  );
  const productionEnd = parseDate(
    payload.productionEndDate,
    "Production end date",
    errors,
  );
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  if (productionStart !== null && productionStart < today) {
    errors.push("Production start date cannot be in the past.");
  }
  if (
    productionStart !== null &&
    productionEnd !== null &&
    productionEnd < productionStart
  ) {
    errors.push("Production end date must be on or after the start date.");
  }

  const productionType = payload.productionType;
  if (!allowedProductionTypes.has(productionType)) {
    errors.push("Select a valid production type.");
  }
  const locationRisk = payload.locationRisk;
  if (!allowedLocations.has(locationRisk)) {
    errors.push("Select a valid location risk category.");
  }
  const securityLevel = payload.securityLevel;
  if (!allowedSecurityLevels.has(securityLevel)) {
    errors.push("Select a valid security arrangement.");
  }
  const priorLossHistory = payload.priorLossHistory;
  if (!allowedLossHistories.has(priorLossHistory)) {
    errors.push("Select a valid prior-loss response.");
  }

  const priorLossDetails =
    payload.priorLossDetails === undefined || payload.priorLossDetails === ""
      ? ""
      : boundedText(payload.priorLossDetails, "Prior-loss details", 5, 1000, errors);
  if (
    ["previous_claims", "pending_claims"].includes(priorLossHistory) &&
    priorLossDetails.length < 5
  ) {
    errors.push("Provide brief details of the previous or pending loss.");
  }

  const activities = payload.activities;
  if (
    !Array.isArray(activities) ||
    activities.length < 1 ||
    activities.length > allowedActivities.size ||
    activities.some((activity) => !allowedActivities.has(activity)) ||
    new Set(activities).size !== activities.length
  ) {
    errors.push("Select only valid filming activities.");
  }

  const submittedEquipment = payload.equipmentInventory;
  const equipmentInventory = [];
  if (
    !Array.isArray(submittedEquipment) ||
    submittedEquipment.length < 1 ||
    submittedEquipment.length > 50
  ) {
    errors.push("Enter between 1 and 50 equipment schedule items.");
  } else {
    submittedEquipment.forEach((item, index) => {
      if (!isPlainObject(item)) {
        errors.push(`Equipment item ${index + 1} is invalid.`);
        return;
      }
      const description = boundedText(
        item.description,
        `Equipment item ${index + 1} description`,
        2,
        120,
        errors,
      );
      const ownership = item.ownership;
      if (!["owned", "rented", "responsible"].includes(ownership)) {
        errors.push(`Equipment item ${index + 1} must be marked owned, rented or otherwise financially responsible.`);
      }
      const declaredValueRupees = positiveAmount(
        item.declaredValueRupees,
        `Equipment item ${index + 1} declared value`,
        errors,
      );
      equipmentInventory.push({
        description,
        ownership,
        declaredValueRupees,
        serialNumber:
          item.serialNumber === undefined || item.serialNumber === ""
            ? ""
            : boundedText(
                item.serialNumber,
                `Equipment item ${index + 1} serial or inventory reference`,
                1,
                100,
                errors,
              ),
        locationSecurity:
          item.locationSecurity === undefined || item.locationSecurity === ""
            ? ""
            : boundedText(
                item.locationSecurity,
                `Equipment item ${index + 1} location and security information`,
                2,
                300,
                errors,
              ),
      });
    });
  }

  const totalEquipmentValueRupees = equipmentInventory.reduce(
    (total, item) => total + item.declaredValueRupees,
    0,
  );
  if (!Number.isSafeInteger(totalEquipmentValueRupees)) {
    errors.push("Combined equipment declared value is too large.");
  }

  if (plan) {
    if (totalEquipmentValueRupees > plan.equipmentLimitRupees) {
      errors.push(
        `Declared eligible equipment exceeds this plan's illustrative maximum of ₹${plan.equipmentLimitRupees.toLocaleString("en-IN")}. Select a higher eligible plan; all limits remain subject to underwriting.`,
      );
    }
    if (requestedEquipmentLimitRupees < totalEquipmentValueRupees) {
      errors.push("Requested equipment sum insured must cover the total declared equipment value.");
    }
    if (requestedEquipmentLimitRupees > plan.equipmentLimitRupees) {
      errors.push(
        `Requested equipment sum insured exceeds this plan's illustrative maximum of ₹${plan.equipmentLimitRupees.toLocaleString("en-IN")}.`,
      );
    }
    if (requestedExtraExpenseLimitRupees > plan.extraExpenseLimitRupees) {
      errors.push(
        `Requested extra-expense limit exceeds this plan's illustrative maximum of ₹${plan.extraExpenseLimitRupees.toLocaleString("en-IN")}.`,
      );
    }
  }

  if (productionBudgetRupees > 0 && totalEquipmentValueRupees > productionBudgetRupees) {
    errors.push("Declared equipment value cannot exceed the production budget; review the entered values.");
  }

  if (errors.length > 0) return { errors };
  const durationDays =
    Math.floor((productionEnd - productionStart) / DAY_IN_MS) + 1;
  if (durationDays > 365) {
    return { errors: ["Production duration cannot exceed 365 calendar days in this prototype."] };
  }

  return {
    errors: [],
    value: {
      plan,
      applicantName,
      applicantEmail,
      applicantPhone,
      productionTitle,
      productionCompany,
      productionBudgetRupees,
      productionStartDate: payload.productionStartDate,
      productionEndDate: payload.productionEndDate,
      durationDays,
      productionType,
      shootingLocation,
      locationRisk,
      activities: [...activities],
      equipmentInventory,
      totalEquipmentValueRupees,
      securityLevel,
      securitySummary,
      priorLossHistory,
      priorLossDetails,
      requestedEquipmentLimitRupees,
      requestedExtraExpenseLimitRupees,
    },
  };
}

function productFactors(values) {
  const activityFactors = values.activities.map((activity) => ({
    key: activity,
    multiplier: ratingConfig.activityFactors[activity],
  }));
  const equipmentBudgetRatio =
    values.totalEquipmentValueRupees / values.productionBudgetRupees;
  const budgetFactor =
    equipmentBudgetRatio > ratingConfig.reviewRules.equipmentBudgetRatio
      ? 1.1
      : 1;

  return [
    {
      key: "productionType",
      label: "Production type",
      multiplier: ratingConfig.productionTypeFactors[values.productionType],
    },
    {
      key: "locationRisk",
      label: "Location risk category",
      multiplier: ratingConfig.locationFactors[values.locationRisk],
    },
    {
      key: "securityLevel",
      label: "Documented security controls",
      multiplier: ratingConfig.securityFactors[values.securityLevel],
    },
    {
      key: "priorLossHistory",
      label: "Prior-loss declaration",
      multiplier: ratingConfig.lossHistoryFactors[values.priorLossHistory],
    },
    {
      key: "equipmentBudgetRatio",
      label: "Equipment-to-budget ratio",
      multiplier: budgetFactor,
      ratio: Number(equipmentBudgetRatio.toFixed(3)),
    },
    ...activityFactors.map((factor) => ({
      ...factor,
      label: `Filming activity: ${factor.key.replaceAll("_", " ")}`,
    })),
  ];
}

export function calculatePremiumEstimate(values) {
  const equipmentBase =
    values.requestedEquipmentLimitRupees *
    ratingConfig.baseRatesPer30Days.equipmentLimit;
  const extraExpenseBase =
    values.requestedExtraExpenseLimitRupees *
    ratingConfig.baseRatesPer30Days.extraExpenseLimit;
  const durationFactor = values.durationDays / 30;
  const factors = productFactors(values);
  const combinedRiskFactor = factors.reduce(
    (combined, factor) => combined * factor.multiplier,
    1,
  );
  const unroundedTotal =
    (equipmentBase + extraExpenseBase) *
    durationFactor *
    combinedRiskFactor;

  return {
    currency: "INR",
    estimatedPremiumRupees: Math.round(unroundedTotal),
    equipmentBasePremiumRupees: Math.round(equipmentBase),
    extraExpenseBasePremiumRupees: Math.round(extraExpenseBase),
    equipmentLimitRupees: values.requestedEquipmentLimitRupees,
    equipmentRatePer30Days:
      ratingConfig.baseRatesPer30Days.equipmentLimit,
    extraExpenseLimitRupees: values.requestedExtraExpenseLimitRupees,
    extraExpenseRatePer30Days:
      ratingConfig.baseRatesPer30Days.extraExpenseLimit,
    durationDays: values.durationDays,
    durationFactor: Number(durationFactor.toFixed(3)),
    combinedRiskFactor: Number(combinedRiskFactor.toFixed(3)),
    factors,
    ratingConfigVersion: ratingConfig.version,
    estimateDisclaimer:
      "Illustrative prototype estimate only; not a market rate, offer, binder or policy premium. Taxes and insurer-specific terms are not included. It is not actuarially validated and requires human underwriting.",
  };
}

export function assessUnderwriting(values) {
  const reasons = [];
  const unusualItems = values.equipmentInventory.filter(
    (item) =>
      item.declaredValueRupees >
      ratingConfig.reviewRules.equipmentItemRupees,
  );
  if (unusualItems.length > 0) {
    reasons.push(
      `${unusualItems.length} equipment item(s) exceed the illustrative per-item review threshold.`,
    );
  }

  const budgetRatio =
    values.totalEquipmentValueRupees / values.productionBudgetRupees;
  if (budgetRatio > ratingConfig.reviewRules.equipmentBudgetRatio) {
    reasons.push("Declared equipment value is high relative to the production budget.");
  }
  if (values.durationDays > ratingConfig.reviewRules.longDurationDays) {
    reasons.push("Production duration exceeds the illustrative review threshold.");
  }
  if (ratingConfig.reviewRules.activities.some((activity) => values.activities.includes(activity))) {
    reasons.push("One or more declared activities require specialist underwriting review.");
  }
  if (ratingConfig.reviewRules.locations.includes(values.locationRisk)) {
    reasons.push("Declared location category requires additional underwriting review.");
  }
  if (ratingConfig.reviewRules.lossHistories.includes(values.priorLossHistory)) {
    reasons.push("Prior or pending loss information requires underwriting review.");
  }
  if (ratingConfig.reviewRules.securityLevels.includes(values.securityLevel)) {
    reasons.push("Security controls are marked as limited and require review.");
  }

  return reasons;
}

export function createRatingSnapshot(values) {
  return {
    termsVersion,
    terms: {
      potentialExclusions: [...productionPotentialExclusions],
      extraExpenseWaitingPeriodDays:
        productionExtraExpenseTerms.waitingPeriodDays,
      extraExpenseSublimits: [...productionExtraExpenseTerms.sublimits],
    },
    plan: {
      slug: values.plan.slug,
      equipmentLimitRupees: values.plan.equipmentLimitRupees,
      extraExpenseLimitRupees: values.plan.extraExpenseLimitRupees,
    },
    deductibles: { ...deductibleConfig },
    rating: structuredClone(ratingConfig),
  };
}

export function validateQuoteAcknowledgements(payload) {
  const errors = [];
  if (!isPlainObject(payload)) {
    return { errors: ["Quote information must be a JSON object."] };
  }
  if (payload.termsVersion !== termsVersion) {
    errors.push("Review and accept the current CineShield terms version.");
  }
  const supplied = payload.acknowledgements;
  const allowedIds = new Set(requiredAcknowledgements.map(({ id }) => id));
  if (
    !Array.isArray(supplied) ||
    supplied.some((id) => typeof id !== "string" || !allowedIds.has(id)) ||
    new Set(supplied).size !== supplied.length
  ) {
    errors.push("Submit only valid, unique acknowledgement identifiers.");
  } else {
    const missing = requiredAcknowledgements
      .filter(({ id }) => !supplied.includes(id))
      .map(({ id }) => id);
    if (missing.length > 0) {
      errors.push("Complete all required quote acknowledgements.");
    }
  }
  return {
    errors,
    value:
      errors.length === 0
        ? {
            termsVersion,
            acknowledgements: [...supplied],
          }
        : undefined,
  };
}

export function publicProductionConfig() {
  return {
    termsVersion,
    requiredAcknowledgements: requiredAcknowledgements.map((item) => ({
      ...item,
    })),
    plans: productionPlans.map((plan) => ({ ...plan })),
    deductibles: { ...deductibleConfig },
    potentialExclusions: [...productionPotentialExclusions],
    extraExpenseTerms: { ...productionExtraExpenseTerms },
    rating: structuredClone(ratingConfig),
    coveredSummary:
      "Scheduled eligible equipment may be covered for accidental physical loss or damage when accepted under the policy. Eligible additional expenses may be considered to continue or complete production following an interruption caused by an insured event.",
    exclusionsSummary:
      `Potential exclusions or restrictions (illustrative examples; not final insurer-approved wording): ${productionPotentialExclusions.join("; ")}. Final terms, exclusions, deductibles, eligibility and underwriting approval apply.`,
    deductibleExample: {
      coveredAssessedEquipmentDamageRupees: 150000,
      deductibleRupees: deductibleConfig.equipmentRupees,
      eligiblePaymentBeforeOtherAdjustmentsRupees:
        150000 - deductibleConfig.equipmentRupees,
      note:
        "Hypothetical example only: assumes the loss is covered and the illustrative deductible applies once to that loss. Actual claim assessment and policy adjustments may differ.",
    },
    ratingDisclaimer: ratingConfig.description,
  };
}
