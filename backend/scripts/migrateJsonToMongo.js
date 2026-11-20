import "dotenv/config";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { connectDB } from "../src/db.js";
import {
  allModels,
  Application,
  CalculationConfiguration,
  Invoice,
  Payment,
  Policy,
  Quote,
  User,
} from "../src/models.js";

process.env.CINESHIELD_STORAGE_MODE = "mongodb";

const backendDirectory = fileURLToPath(new URL("..", import.meta.url));
const sourcePath =
  process.env.CINESHIELD_DATA_FILE ??
  join(backendDirectory, "data", "records.json");
const counts = {};
const failures = [];

function count(entity, result) {
  counts[entity] ??= { imported: 0, skipped: 0, failed: 0 };
  counts[entity][result] += 1;
}

function legacyId(prefix, ...parts) {
  return [prefix, ...parts].filter(Boolean).join(":");
}

async function upsert(Model, filter, update, entity) {
  try {
    const result = await Model.updateOne(filter, { $set: update }, { upsert: true });
    count(entity, result.upsertedCount ? "imported" : "skipped");
    return Model.findOne(filter);
  } catch (error) {
    count(entity, "failed");
    failures.push({ entity, filter, error: error.message });
    throw error;
  }
}

async function migrate() {
  const source = JSON.parse(await readFile(sourcePath, "utf8"));
  if (
    source?.version !== 1 ||
    !Array.isArray(source.users) ||
    !Array.isArray(source.quotes) ||
    !Array.isArray(source.boxOfficeApplications) ||
    !Array.isArray(source.boxOfficeCalculationConfigurations)
  ) {
    throw new Error("records.json does not match the supported version 1 structure.");
  }

  await connectDB();
  const session = await mongoose.startSession();
  const topologyType = mongoose.connection.getClient().topology?.description?.type;
  const supportsTransactions = topologyType === "ReplicaSetWithPrimary" || topologyType === "Sharded";
  const dbSession = supportsTransactions ? session : undefined;
  try {
    const migrateRecords = async () => {
      for (const user of source.users) {
        await User.updateOne(
          { legacyId: user.id },
          { $set: { ...user, legacyId: user.id } },
          { upsert: true, session: dbSession },
        );
        count("users", "imported");
      }
      for (const quote of source.quotes) {
        await Quote.updateOne(
          { legacyId: quote.id },
          { $set: { legacyId: quote.id, ownerLegacyId: quote.ownerId, payload: quote } },
          { upsert: true, session: dbSession },
        );
        count("quotes", "imported");
      }
      for (const configuration of source.boxOfficeCalculationConfigurations) {
        await CalculationConfiguration.updateOne(
          { version: configuration.version },
          { $set: configuration },
          { upsert: true, session: dbSession },
        );
        count("calculationConfigurations", "imported");
      }

      for (const application of source.boxOfficeApplications) {
        const savedApplication = await Application.findOneAndUpdate(
          { legacyId: application.id },
          {
            $set: {
              legacyId: application.id,
              ownerLegacyId: application.ownerId,
              owner: (await User.findOne({ legacyId: application.ownerId }).session(dbSession))?._id,
              status: application.status,
              payload: application,
              migratedAt: new Date(),
            },
          },
          { upsert: true, new: true, session: dbSession },
        );
        count("applications", "imported");

        const policy = application.policy;
        let savedPolicy = null;
        if (policy) {
          savedPolicy = await Policy.findOneAndUpdate(
            { legacyId: policy.id ?? policy.policyNumber ?? application.id },
            {
              $set: {
                legacyId: policy.id ?? policy.policyNumber ?? application.id,
                policyNumber: policy.policyNumber,
                applicationLegacyId: application.id,
                application: savedApplication._id,
                financialSnapshot: policy.financialSnapshot,
                payload: policy,
              },
            },
            { upsert: true, new: true, session: dbSession },
          );
          count("policies", "imported");
        }

        const billing = policy?.billing ?? application.payment;
        for (const payment of billing?.payments ?? []) {
          const savedPayment = await Payment.findOneAndUpdate(
            { legacyId: payment.id },
            {
              $set: {
                legacyId: payment.id,
                applicationLegacyId: application.id,
                policyLegacyId: savedPolicy?.legacyId,
                application: savedApplication._id,
                policy: savedPolicy?._id,
                paymentReference: payment.paymentReference,
                amountRupees: payment.amountRupees,
                paidAt: payment.paidAt,
                payload: payment,
              },
            },
            { upsert: true, new: true, session: dbSession },
          );
          count("payments", "imported");
          const invoice = (billing.invoices ?? []).find((item) => item.paymentId === payment.id);
          if (invoice) {
            await Invoice.findOneAndUpdate(
              { legacyId: invoice.id },
              {
                $set: {
                  legacyId: invoice.id,
                  invoiceNumber: invoice.invoiceNumber,
                  applicationLegacyId: application.id,
                  policyLegacyId: savedPolicy?.legacyId,
                  paymentLegacyId: payment.id,
                  application: savedApplication._id,
                  policy: savedPolicy?._id,
                  payment: savedPayment._id,
                  payload: invoice,
                },
              },
              { upsert: true, session: dbSession },
            );
            count("invoices", "imported");
          }
        }

        const childEntries = [
          ["riskAssessments", application.riskAssessments, allModels.RiskAssessment],
          ["reviewerDecisions", application.reviewDecisions, allModels.ReviewerDecision],
          ["auditEvents", application.auditEvents, allModels.AuditEvent],
          ["claims", application.claims, allModels.Claim],
        ];
        for (const [entity, entries, Model] of childEntries) {
          for (const [index, payload] of (entries ?? []).entries()) {
            const id = payload.id ?? legacyId(entity, application.id, index);
            await Model.updateOne(
              { legacyId: id },
              {
                $set: {
                  legacyId: id,
                  applicationLegacyId: application.id,
                  application: savedApplication._id,
                  payload,
                },
              },
              { upsert: true, session: dbSession },
            );
            count(entity, "imported");
            if (entity === "claims") {
              for (const [evidenceIndex, evidence] of (payload.revenueEvidence ?? []).entries()) {
                const evidenceId = evidence.id ?? legacyId("evidence", id, evidenceIndex);
                await allModels.Evidence.updateOne(
                  { legacyId: evidenceId },
                  {
                    $set: {
                      legacyId: evidenceId,
                      applicationLegacyId: application.id,
                      application: savedApplication._id,
                      payload: evidence,
                    },
                  },
                  { upsert: true, session: dbSession },
                );
                count("evidence", "imported");
              }
            }
          }
        }
      }
    };
    if (supportsTransactions) await session.withTransaction(migrateRecords);
    else await migrateRecords();
  } finally {
    await session.endSession();
    await mongoose.disconnect();
  }
  if (failures.length) {
    throw new Error(`Migration failed for ${failures.length} records.`);
  }
  console.log(JSON.stringify({ sourcePath, counts }, null, 2));
}

migrate().catch((error) => {
  console.error("JSON to MongoDB migration failed:", error.message);
  if (failures.length) console.error(JSON.stringify(failures, null, 2));
  process.exitCode = 1;
});
