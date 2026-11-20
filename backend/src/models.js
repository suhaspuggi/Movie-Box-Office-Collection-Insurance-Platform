import mongoose from "mongoose";

const { Schema } = mongoose;

const documentSchema = new Schema({}, { strict: false, _id: false });

const userSchema = new Schema(
  {
    legacyId: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, unique: true, index: true },
    name: String,
    role: { type: String, enum: ["customer", "reviewer"], default: "customer" },
    passwordSalt: String,
    passwordHash: String,
    createdAt: Date,
    source: { type: String, default: "json-migration" },
  },
  { timestamps: true, strict: false },
);

const applicationSchema = new Schema(
  {
    legacyId: { type: String, required: true, unique: true, index: true },
    ownerLegacyId: { type: String, index: true },
    owner: { type: Schema.Types.ObjectId, ref: "User" },
    status: String,
    payload: { type: Schema.Types.Mixed, required: true },
    migratedAt: Date,
  },
  { timestamps: true, strict: false },
);

const quoteSchema = new Schema(
  {
    legacyId: { type: String, required: true, unique: true, index: true },
    ownerLegacyId: String,
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, strict: false },
);

const configurationSchema = new Schema(
  {
    legacyId: { type: String, unique: true, sparse: true, index: true },
    version: { type: String, required: true, unique: true },
    configuration: { type: Schema.Types.Mixed, required: true },
    recordedAt: Date,
  },
  { strict: false },
);

const childSchema = new Schema(
  {
    legacyId: { type: String, required: true, unique: true, index: true },
    applicationLegacyId: { type: String, required: true, index: true },
    application: { type: Schema.Types.ObjectId, ref: "Application" },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, strict: false },
);

const paymentSchema = new Schema(
  {
    legacyId: { type: String, required: true, unique: true, index: true },
    applicationLegacyId: { type: String, required: true, index: true },
    policyLegacyId: { type: String, index: true },
    application: { type: Schema.Types.ObjectId, ref: "Application" },
    policy: { type: Schema.Types.ObjectId, ref: "Policy" },
    paymentReference: { type: String, required: true, unique: true, index: true },
    amountRupees: { type: Number, required: true },
    paidAt: Date,
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, strict: false },
);

const invoiceSchema = new Schema(
  {
    legacyId: { type: String, required: true, unique: true, index: true },
    invoiceNumber: { type: String, required: true, unique: true, index: true },
    applicationLegacyId: { type: String, required: true, index: true },
    policyLegacyId: String,
    paymentLegacyId: { type: String, required: true, index: true },
    application: { type: Schema.Types.ObjectId, ref: "Application" },
    policy: { type: Schema.Types.ObjectId, ref: "Policy" },
    payment: { type: Schema.Types.ObjectId, ref: "Payment" },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, strict: false },
);

const policySchema = new Schema(
  {
    legacyId: { type: String, required: true, unique: true, index: true },
    policyNumber: { type: String, unique: true, sparse: true, index: true },
    applicationLegacyId: { type: String, required: true, unique: true, index: true },
    application: { type: Schema.Types.ObjectId, ref: "Application" },
    financialSnapshot: { type: Schema.Types.Mixed },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, strict: false },
);

function createChildModel(name) {
  return mongoose.models[name] ?? mongoose.model(name, childSchema, `${name.toLowerCase()}s`);
}

export const User = mongoose.models.User ?? mongoose.model("User", userSchema, "users");
export const Application =
  mongoose.models.Application ??
  mongoose.model("Application", applicationSchema, "applications");
export const Quote = mongoose.models.Quote ?? mongoose.model("Quote", quoteSchema, "quotes");
export const CalculationConfiguration =
  mongoose.models.CalculationConfiguration ??
  mongoose.model("CalculationConfiguration", configurationSchema, "calculationConfigurations");
export const Policy = mongoose.models.Policy ?? mongoose.model("Policy", policySchema, "policies");
export const Payment = mongoose.models.Payment ?? mongoose.model("Payment", paymentSchema, "payments");
export const Invoice = mongoose.models.Invoice ?? mongoose.model("Invoice", invoiceSchema, "invoices");
export const RiskAssessment = createChildModel("RiskAssessment");
export const ReviewerDecision = createChildModel("ReviewerDecision");
export const AuditEvent = createChildModel("AuditEvent");
export const Claim = createChildModel("Claim");
export const Evidence = createChildModel("Evidence");

export const allModels = {
  User,
  Application,
  Quote,
  CalculationConfiguration,
  Policy,
  Payment,
  Invoice,
  RiskAssessment,
  ReviewerDecision,
  AuditEvent,
  Claim,
  Evidence,
};
