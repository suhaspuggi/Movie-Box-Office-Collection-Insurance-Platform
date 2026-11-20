import mongoose from "mongoose";
import {
  Application,
  CalculationConfiguration,
  Invoice,
  Payment,
  Policy,
  Quote,
  User,
} from "./models.js";

export function getStorageMode() {
  const mode = process.env.CINESHIELD_STORAGE_MODE ?? "json";
  if (mode !== "json" && mode !== "mongodb") {
    throw new Error('CINESHIELD_STORAGE_MODE must be "json" or "mongodb".');
  }
  return mode;
}

export function disableRetryableWrites(mongoURI) {
  const [uri, fragment] = mongoURI.split("#", 2);
  const separator = uri.includes("?") ? "&" : "?";
  const configuredURI = /([?&])retryWrites=[^&]*/i.test(uri)
    ? uri.replace(/([?&])retryWrites=[^&]*/i, "$1retryWrites=false")
    : `${uri}${separator}retryWrites=false`;
  return fragment === undefined ? configuredURI : `${configuredURI}#${fragment}`;
}

export function supportsMongoTransactions(connection = mongoose.connection) {
  const topologyType = connection.getClient?.().topology?.description?.type;
  return topologyType === "ReplicaSetWithPrimary" || topologyType === "Sharded";
}

export async function connectDB() {
  const mode = getStorageMode();
  if (mode === "json") {
    console.log("Using JSON storage; MongoDB integration is disabled for this local run.");
    return { mode };
  }
  const mongoURI = process.env.MONGODB_URI;

  if (!mongoURI) {
    throw new Error("MONGODB_URI is missing from environment variables");
  }

  await mongoose.connect(disableRetryableWrites(mongoURI), { retryWrites: false });

  console.log("MongoDB connected:", mongoose.connection.name);
  return { mode };
}

export async function loadMongoStore() {
  const [users, quotes, applications, configurations] = await Promise.all([
    User.find().lean(),
    Quote.find().lean(),
    Application.find().lean(),
    CalculationConfiguration.find().lean(),
  ]);
  return {
    version: 1,
    users: users.map(({ _id, __v, legacyId, ...user }) => ({ ...user, id: legacyId })),
    quotes: quotes.map(({ _id, __v, legacyId, payload, ...quote }) => ({
      ...quote,
      ...payload,
      id: legacyId,
    })),
    boxOfficeApplications: applications.map(({ _id, __v, legacyId, payload }) => ({
      ...payload,
      id: legacyId,
    })),
    boxOfficeCalculationConfigurations: configurations.map(
      ({ _id, __v, ...configuration }) => configuration,
    ),
  };
}

export function shouldUseJsonTestStore() {
  return Boolean(
    process.env.CINESHIELD_DATA_FILE &&
      mongoose.connection.readyState !== 1,
  );
}

export async function persistMongoStore(store) {
  if (!supportsMongoTransactions()) {
    await persistMongoStoreData(store, null);
    return;
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => persistMongoStoreData(store, session));
  } finally {
    await session.endSession();
  }
}

async function persistMongoStoreData(store, transactionSession) {
    const sessionOptions = transactionSession ? { session: transactionSession } : {};
    const sessionQuery = (query) =>
      transactionSession ? query.session(transactionSession) : query;
    await Promise.all(
      store.users.map((user) =>
        User.findOneAndUpdate(
          { legacyId: user.id },
          { $set: { ...user, legacyId: user.id } },
          { upsert: true, new: true, ...sessionOptions, setDefaultsOnInsert: true },
        ),
      ),
    );
    await Promise.all(
      store.quotes.map((quote) =>
        Quote.findOneAndUpdate(
          { legacyId: quote.id },
          {
            $set: {
              legacyId: quote.id,
              ownerLegacyId: quote.ownerId,
              payload: quote,
            },
          },
          { upsert: true, ...sessionOptions },
        ),
      ),
    );
    await Promise.all(
      store.boxOfficeApplications.map(async (application) => {
        const owner = await sessionQuery(
          User.findOne({ legacyId: application.ownerId }),
        );
        const saved = await Application.findOneAndUpdate(
          { legacyId: application.id },
          {
            $set: {
              legacyId: application.id,
              ownerLegacyId: application.ownerId,
              owner: owner?._id,
              status: application.status,
              payload: application,
            },
          },
          { upsert: true, new: true, ...sessionOptions },
        );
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
                application: saved._id,
                financialSnapshot: policy.financialSnapshot,
                payload: policy,
              },
            },
            { upsert: true, new: true, ...sessionOptions },
          );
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
                application: saved._id,
                policy: savedPolicy?._id,
                paymentReference: payment.paymentReference,
                amountRupees: payment.amountRupees,
                paidAt: payment.paidAt,
                payload: payment,
              },
            },
            { upsert: true, ...sessionOptions },
          );
          const invoice = (billing.invoices ?? []).find(
            ({ paymentId }) => paymentId === payment.id,
          );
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
                  application: saved._id,
                  policy: savedPolicy?._id,
                  payment: savedPayment?._id,
                  payload: invoice,
                },
              },
              { upsert: true, ...sessionOptions },
            );
          }
        }
      }),
    );
    await Promise.all(
      store.boxOfficeCalculationConfigurations.map((configuration) =>
        CalculationConfiguration.findOneAndUpdate(
          { version: configuration.version },
          { $set: configuration },
          { upsert: true, ...sessionOptions },
        ),
      ),
    );
}