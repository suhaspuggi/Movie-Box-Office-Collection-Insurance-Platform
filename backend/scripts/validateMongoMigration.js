import "dotenv/config";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { connectDB } from "../src/db.js";
import { allModels, Application, Policy, Payment, Invoice, User } from "../src/models.js";

const backendDirectory = fileURLToPath(new URL("..", import.meta.url));
const sourcePath =
  process.env.CINESHIELD_DATA_FILE ??
  join(backendDirectory, "data", "records.json");

function ids(records) {
  return new Set(records.map((record) => record.id));
}

function expectedChildIds(applications, field) {
  const sourceField = field === "reviewerDecisions" ? "reviewDecisions" : field;
  return new Set(
    applications.flatMap((application) =>
      (application[sourceField] ?? []).map(
        (record, index) => record.id ?? `${field}:${application.id}${index ? `:${index}` : ""}`,
      ),
    ),
  );
}

function expectedEvidenceIds(applications) {
  return new Set(
    applications.flatMap((application) =>
      (application.claims ?? []).flatMap((claim) =>
        (claim.revenueEvidence ?? []).map(
          (evidence, index) =>
            evidence.id ??
            `evidence:${claim.id ?? ""}${index ? `:${index}` : ""}`,
        ),
      ),
    ),
  );
}

async function validate() {
  const source = JSON.parse(await readFile(sourcePath, "utf8"));
  process.env.CINESHIELD_STORAGE_MODE = "mongodb";
  await connectDB();
  const [users, applications, policies, payments, invoices, risks, decisions, audits, claims, evidence] =
    await Promise.all([
      User.find().lean(),
      Application.find().lean(),
      Policy.find().lean(),
      Payment.find().lean(),
      Invoice.find().lean(),
      allModels.RiskAssessment.find().lean(),
      allModels.ReviewerDecision.find().lean(),
      allModels.AuditEvent.find().lean(),
      allModels.Claim.find().lean(),
      allModels.Evidence.find().lean(),
    ]);
  const expected = {
    users: source.users,
    applications: source.boxOfficeApplications,
    policies: source.boxOfficeApplications.filter((item) => item.policy).map((item) => item.policy),
    payments: source.boxOfficeApplications.flatMap((item) => item.policy?.billing?.payments ?? []),
    invoices: source.boxOfficeApplications.flatMap((item) => item.policy?.billing?.invoices ?? []),
    riskAssessments: source.boxOfficeApplications.flatMap((item) => item.riskAssessments ?? []),
    reviewerDecisions: source.boxOfficeApplications.flatMap((item) => item.reviewDecisions ?? []),
    auditEvents: source.boxOfficeApplications.flatMap((item) => item.auditEvents ?? []),
    claims: source.boxOfficeApplications.flatMap((item) => item.claims ?? []),
    evidence: source.boxOfficeApplications.flatMap((item) =>
      (item.claims ?? []).flatMap((claim) => claim.revenueEvidence ?? []),
    ),
  };
  const actual = { users, applications, policies, payments, invoices, riskAssessments: risks, reviewerDecisions: decisions, auditEvents: audits, claims, evidence };
  const mismatches = [];
  for (const [entity, expectedRecords] of Object.entries(expected)) {
    const actualIds = new Set((actual[entity] ?? []).map((record) => record.legacyId));
    const expectedIds =
      ["riskAssessments", "reviewerDecisions", "auditEvents", "claims"].includes(entity)
        ? expectedChildIds(source.boxOfficeApplications, entity)
        : entity === "evidence"
          ? expectedEvidenceIds(source.boxOfficeApplications)
        : new Set(expectedRecords.map((record, index) => record.id ?? `${entity}:${index}`));
    if (actualIds.size !== expectedIds.size || [...expectedIds].some((id) => !actualIds.has(id))) {
      mismatches.push({ entity, expected: expectedIds.size, actual: actualIds.size });
    }
  }
  for (const application of applications) {
    if (application.payload?.policy) {
      const policy = policies.find((candidate) => candidate.applicationLegacyId === application.legacyId);
      if (!policy || policy.applicationLegacyId !== application.legacyId) mismatches.push({ entity: "policyRelationship", id: application.legacyId });
    }
  }
  const result = { valid: mismatches.length === 0, counts: Object.fromEntries(Object.entries(actual).map(([key, value]) => [key, value.length])), mismatches };
  console.log(JSON.stringify(result, null, 2));
  await mongoose.disconnect();
  if (!result.valid) process.exitCode = 1;
}

validate().catch((error) => {
  console.error("MongoDB migration validation failed:", error.message);
  process.exitCode = 1;
});
