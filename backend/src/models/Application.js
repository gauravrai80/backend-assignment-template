const mongoose = require("mongoose");

const {
  applicationStatuses,
  validStatusTransitions,
} = require("../config/constants");

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: applicationStatuses,
      required: true,
    },
    note: {
      type: String,
      trim: true,
      default: "",
    },
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    _id: false,
  }
);

const applicationSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    program: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Program",
      required: true,
      index: true,
    },
    university: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "University",
      required: true,
      index: true,
    },
    destinationCountry: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    intake: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: applicationStatuses,
      default: "applied",
      index: true,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [{ status: "applied", note: "Application submitted." }],
      validate: {
        validator(history) {
          return Array.isArray(history) && history.length > 0;
        },
        message: "statusHistory must contain at least one entry.",
      },
    },
  },
  {
    timestamps: true,
  }
);

applicationSchema.index({ student: 1, program: 1 }, { unique: true });
applicationSchema.index({ student: 1, status: 1, createdAt: -1 });
applicationSchema.index({ destinationCountry: 1, status: 1 });

applicationSchema.pre("validate", function syncStatusFromHistory(next) {
  const latestStatusEntry = this.statusHistory?.[this.statusHistory.length - 1];

  if (!latestStatusEntry) {
    return next(new Error("Application status history is required."));
  }

  this.status = latestStatusEntry.status;
  next();
});

applicationSchema.methods.canTransitionTo = function canTransitionTo(nextStatus) {
  return validStatusTransitions[this.status]?.includes(nextStatus) || false;
};

applicationSchema.methods.addStatusHistory = function addStatusHistory(status, note = "") {
  if (!this.canTransitionTo(status)) {
    throw new Error(`Invalid status transition from ${this.status} to ${status}.`);
  }

  this.statusHistory.push({
    status,
    note: note.trim(),
    changedAt: new Date(),
  });
  this.status = status;
};

module.exports = mongoose.model("Application", applicationSchema);
