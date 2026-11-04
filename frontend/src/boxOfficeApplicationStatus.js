const statusLabels = {
  active: "Active",
  approved_for_issuance: "Approved for issuance",
  additional_information_required: "Additional information required",
  customer_response_received: "Response submitted — awaiting reviewer",
  issued: "Issued — not active",
  policy_issued: "Policy issued — not active",
  approved_for_academic_review: "Approved for academic review only",
  rejected_for_academic_review: "Rejected for academic review",
};

export function getLatestBoxOfficeReviewerDecision(application) {
  const decisions = [
    ...(application.reviewDecisions ?? []).filter(
      ({ decision, revenueEntryId }) =>
        !revenueEntryId &&
        ["approved", "rejected", "needs_clarification"].includes(decision),
    ),
    ...(application.reviewOutcome ? [application.reviewOutcome] : []),
  ];

  return decisions.reduce((latest, candidate) => {
    if (!latest) return candidate;
    const candidateTime = Date.parse(candidate.occurredAt) || 0;
    const latestTime = Date.parse(latest.occurredAt) || 0;
    return candidateTime >= latestTime ? candidate : latest;
  }, null);
}

export function getCustomerFacingBoxOfficeStatus(application) {
  const decision = getLatestBoxOfficeReviewerDecision(application);
  if (decision?.decision === "approved") {
    if (application.policy?.status === "active" || application.status === "active") {
      return "active";
    }
    if (
      application.policy ||
      ["policy_issued", "approved_for_issuance"].includes(application.status)
    ) {
      return "policy_issued";
    }
    return "approved_for_academic_review";
  }
  if (decision?.decision === "rejected") return "rejected_for_academic_review";

  if (decision?.decision === "needs_clarification") {
    const latestResponse = (application.customerResponses ?? []).reduce(
      (latest, response) => {
        if (!latest) return response;
        return (Date.parse(response.submittedAt) || 0) >=
          (Date.parse(latest.submittedAt) || 0)
          ? response
          : latest;
      },
      null,
    );

    return latestResponse &&
      (Date.parse(latestResponse.submittedAt) || 0) >
        (Date.parse(decision.occurredAt) || 0)
      ? "customer_response_received"
      : "additional_information_required";
  }

  return application.status;
}

export function hasOutstandingBoxOfficeClarification(application) {
  return (
    getCustomerFacingBoxOfficeStatus(application) ===
    "additional_information_required"
  );
}

export function boxOfficeApplicationStatusLabel(status) {
  return statusLabels[status] ?? status.replaceAll("_", " ");
}
