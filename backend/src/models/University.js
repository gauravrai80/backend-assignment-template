const mongoose = require("mongoose");

const universitySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    country: {
      type: String,
      required: true,
      index: true,
    },
    city: {
      type: String,
      required: true,
    },
    partnerType: {
      type: String,
      enum: ["direct", "recruitment-partner", "institution-partner"],
      default: "direct",
    },
    qsRanking: {
      type: Number,
      index: true,
    },
    scholarshipAvailable: {
      type: Boolean,
      default: false,
    },
    popularScore: {
      type: Number,
      default: 0,
      index: true,
    },
    tags: [String],
    websiteUrl: String,
  },
  {
    timestamps: true,
  }
);

universitySchema.index({ name: "text", country: "text", city: "text" });
universitySchema.index({ country: 1, partnerType: 1, qsRanking: 1 });
universitySchema.index({ country: 1, popularScore: -1, qsRanking: 1 });

module.exports = mongoose.model("University", universitySchema);
