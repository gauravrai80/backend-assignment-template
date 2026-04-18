const jwt = require("jsonwebtoken");

const env = require("../config/env");
const Student = require("../models/Student");
const asyncHandler = require("../utils/asyncHandler");
const HttpError = require("../utils/httpError");

function generateToken(studentId) {
  return jwt.sign({}, env.jwtSecret, {
    subject: studentId.toString(),
    expiresIn: env.jwtExpiresIn,
  });
}

function sanitizeStudent(student) {
  return {
    id: student._id,
    fullName: student.fullName,
    email: student.email,
    role: student.role,
    targetCountries: student.targetCountries,
    interestedFields: student.interestedFields,
    preferredIntake: student.preferredIntake,
    maxBudgetUsd: student.maxBudgetUsd,
    englishTest: student.englishTest,
    profileComplete: student.profileComplete,
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,
  };
}

const register = asyncHandler(async (req, res) => {
  const { fullName, email, password } = req.body;

  if (!fullName || !email || !password) {
    throw new HttpError(400, "Full name, email, and password are required.");
  }

  if (password.length < 8) {
    throw new HttpError(400, "Password must be at least 8 characters long.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingStudent = await Student.findOne({ email: normalizedEmail });

  if (existingStudent) {
    throw new HttpError(409, "An account with this email already exists.");
  }

  const student = await Student.create({
    ...req.body,
    fullName: fullName.trim(),
    email: normalizedEmail,
    password,
  });

  res.status(201).json({
    success: true,
    message: "Registration successful.",
    data: {
      user: sanitizeStudent(student),
    },
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw new HttpError(400, "Email and password are required.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const student = await Student.findOne({ email: normalizedEmail }).select(
    "+password"
  );

  if (!student) {
    throw new HttpError(401, "Invalid email or password.");
  }

  const passwordMatches = await student.comparePassword(password);

  if (!passwordMatches) {
    throw new HttpError(401, "Invalid email or password.");
  }

  const token = generateToken(student._id);

  res.json({
    success: true,
    message: "Login successful.",
    data: {
      token,
      user: sanitizeStudent(student),
    },
  });
});

const me = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: {
      user: sanitizeStudent(req.user),
    },
  });
});

module.exports = {
  register,
  login,
  me,
};
