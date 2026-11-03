import mongoose from "mongoose";

const verificationStatuses = ["unverified", "verified", "rejected"];
const dataSources = ["manual", "public_source", "synthetic"];

const historicalFilmSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    releaseYear: {
      type: Number,
      required: true,
      min: 1888,
      validate: {
        validator: Number.isInteger,
        message: "releaseYear must be a whole number.",
      },
    },
    language: { type: String, trim: true },
    genres: { type: [{ type: String, trim: true }], default: [] },
    productionCompany: { type: String, trim: true },
    director: { type: String, trim: true },
    productionBudget: { type: Number, required: true, min: 0 },
    budgetCurrency: { type: String, required: true, default: "INR", trim: true, uppercase: true },
    // Eligible revenue is the producer's net revenue under the academic model, not gross box office.
    eligibleRevenue: {
      type: Number,
      min: 0,
      required() {
        return this.revenueVerificationStatus === "verified";
      },
    },
    revenueCurrency: {
      type: String,
      trim: true,
      uppercase: true,
      required() {
        return this.revenueVerificationStatus === "verified";
      },
    },
    revenuePeriodEnd: { type: Date },
    budgetSource: { type: String, trim: true },
    revenueSource: {
      type: String,
      trim: true,
      required() {
        return this.revenueVerificationStatus === "verified";
      },
    },
    budgetVerificationStatus: {
      type: String,
      enum: verificationStatuses,
      default: "unverified",
    },
    revenueVerificationStatus: {
      type: String,
      enum: verificationStatuses,
      default: "unverified",
    },
    evidenceNotes: { type: String, trim: true },
    dataSource: { type: String, required: true, enum: dataSources, trim: true },
  },
  { timestamps: true, strict: "throw" },
);

historicalFilmSchema.index({ title: 1, releaseYear: 1 });

const HistoricalFilm =
  mongoose.models.HistoricalFilm ??
  mongoose.model("HistoricalFilm", historicalFilmSchema);

export default HistoricalFilm;
