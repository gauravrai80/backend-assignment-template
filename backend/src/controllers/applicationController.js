const mongoose = require("mongoose");

const Application = require("../models/Application");
const Program = require("../models/Program");
const Student = require("../models/Student");
const asyncHandler = require("../utils/asyncHandler");
const HttpError = require("../utils/httpError");

function isValidObjectId(value) {
  return mongoose.Types.ObjectId.isValid(value);
}

function canAccessStudentScope(req, studentId) {
  return (
    req.user?.role === "counselor" ||
    req.user?._id?.toString() === studentId?.toString()
  );
}

async function findApplicationById(applicationId) {
  if (!isValidObjectId(applicationId)) {
    throw new HttpError(400, "Invalid application id.");
  }

  const application = await Application.findById(applicationId)
    .populate("student", "fullName email role")
    .populate("program", "title degreeLevel tuitionFeeUsd intakes")
    .populate("university", "name country city");

  if (!application) {
    throw new HttpError(404, "Application not found.");
  }

  return application;
}

const listApplications = asyncHandler(async (req, res) => {
  const { studentId, status } = req.query;
  const filters = {};

  if (studentId) {
    if (!isValidObjectId(studentId)) {
      throw new HttpError(400, "Invalid student id.");
    }

    if (!canAccessStudentScope(req, studentId)) {
      throw new HttpError(403, "You are not allowed to access these applications.");
    }

    filters.student = studentId;
  } else if (req.user.role !== "counselor") {
    filters.student = req.user._id;
  }

  if (status) {
    filters.status = status;
  }

  const applications = await Application.find(filters)
    .populate("student", "fullName email role")
    .populate("program", "title degreeLevel tuitionFeeUsd")
    .populate("university", "name country city")
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    success: true,
    data: applications,
  });
});

const createApplication = asyncHandler(async (req, res) => {
  const { studentId, programId, intake, note = "" } = req.body;

  if (!studentId || !programId || !intake) {
    throw new HttpError(400, "studentId, programId, and intake are required.");
  }

  if (!isValidObjectId(studentId)) {
    throw new HttpError(400, "Invalid student id.");
  }

  if (!isValidObjectId(programId)) {
    throw new HttpError(400, "Invalid program id.");
  }

  if (!canAccessStudentScope(req, studentId)) {
    throw new HttpError(403, "You are not allowed to create applications for this student.");
  }

  const [student, program, existingApplication] = await Promise.all([
    Student.findById(studentId).select("_id").lean(),
    Program.findById(programId).select(
      "_id university country intakes title degreeLevel tuitionFeeUsd"
    ).lean(),
    Application.findOne({ student: studentId, program: programId })
      .select("_id")
      .lean(),
  ]);

  if (!student) {
    throw new HttpError(404, "Student not found.");
  }

  if (!program) {
    throw new HttpError(404, "Program not found.");
  }

  if (existingApplication) {
    throw new HttpError(
      409,
      "An application for this student and program already exists."
    );
  }

  const normalizedIntake = intake.trim();
  const matchingIntake = program.intakes.find(
    (programIntake) => programIntake.toLowerCase() === normalizedIntake.toLowerCase()
  );

  if (!matchingIntake) {
    throw new HttpError(400, "Selected intake is not available for this program.");
  }

  let application;

  try {
    application = await Application.create({
      student: studentId,
      program: programId,
      university: program.university,
      destinationCountry: program.country,
      intake: matchingIntake,
      status: "applied",
      statusHistory: [
        {
          status: "applied",
          note: note.trim() || "Application submitted.",
          changedAt: new Date(),
        },
      ],
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(
        409,
        "An application for this student and program already exists."
      );
    }

    throw error;
  }

  const populatedApplication = await findApplicationById(application._id);

  res.status(201).json({
    success: true,
    data: populatedApplication,
  });
});

const updateApplicationStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, note = "" } = req.body;

  if (!status) {
    throw new HttpError(400, "status is required.");
  }

  if (!isValidObjectId(id)) {
    throw new HttpError(400, "Invalid application id.");
  }

  const application = await Application.findById(id);

  if (!application) {
    throw new HttpError(404, "Application not found.");
  }

  if (!canAccessStudentScope(req, application.student)) {
    throw new HttpError(403, "You are not allowed to update this application.");
  }

  if (application.status === status) {
    throw new HttpError(400, "Application is already in the requested status.");
  }

  if (!application.canTransitionTo(status)) {
    throw new HttpError(
      400,
      `Invalid status transition from ${application.status} to ${status}.`
    );
  }

  application.addStatusHistory(status, note);
  await application.save();

  const populatedApplication = await findApplicationById(application._id);

  res.json({
    success: true,
    data: populatedApplication,
  });
});

const getApplicationHistory = asyncHandler(async (req, res) => {
  const application = await findApplicationById(req.params.id);

  if (!canAccessStudentScope(req, application.student?._id || application.student)) {
    throw new HttpError(403, "You are not allowed to access this application.");
  }

  res.json({
    success: true,
    data: {
      applicationId: application._id,
      currentStatus: application.status,
      statusHistory: application.statusHistory,
    },
  });
});

module.exports = {
  createApplication,
  getApplicationHistory,
  listApplications,
  updateApplicationStatus,
};
