const request = require("supertest");
const jwt = require("jsonwebtoken");

jest.mock("../src/models/Student", () => ({
  create: jest.fn(),
  findById: jest.fn(),
  findOne: jest.fn(),
}));

const env = require("../src/config/env");
const app = require("../src/app");
const Student = require("../src/models/Student");

function createSelectChain(result) {
  return {
    select: jest.fn().mockResolvedValue(result),
  };
}

describe("Authentication APIs", () => {
  describe("POST /api/auth/register", () => {
    it("registers a new user successfully", async () => {
      const createdStudent = {
        _id: "507f1f77bcf86cd799439011",
        fullName: "Aarav Malhotra",
        email: "aarav@example.com",
        role: "student",
        targetCountries: [],
        interestedFields: [],
        preferredIntake: "",
        maxBudgetUsd: 0,
        englishTest: { exam: "IELTS", score: 0 },
        profileComplete: false,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      };

      Student.findOne.mockResolvedValue(null);
      Student.create.mockResolvedValue(createdStudent);

      const response = await request(app).post("/api/auth/register").send({
        fullName: "  Aarav Malhotra  ",
        email: "AARAV@example.com",
        password: "Candidate123!",
      });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user.email).toBe("aarav@example.com");
      expect(Student.create).toHaveBeenCalledWith(
        expect.objectContaining({
          fullName: "Aarav Malhotra",
          email: "aarav@example.com",
          password: "Candidate123!",
        })
      );
    });

    it("rejects duplicate email registration", async () => {
      Student.findOne.mockResolvedValue({ _id: "existing-user" });

      const response = await request(app).post("/api/auth/register").send({
        fullName: "Aarav Malhotra",
        email: "aarav@example.com",
        password: "Candidate123!",
      });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/already exists/i);
    });
  });

  describe("POST /api/auth/login", () => {
    it("logs in successfully and returns a token", async () => {
      const student = {
        _id: "507f1f77bcf86cd799439012",
        fullName: "Sara Khan",
        email: "sara@example.com",
        role: "student",
        targetCountries: [],
        interestedFields: [],
        preferredIntake: "",
        maxBudgetUsd: 0,
        englishTest: { exam: "IELTS", score: 0 },
        profileComplete: true,
        comparePassword: jest.fn().mockResolvedValue(true),
      };

      Student.findOne.mockReturnValue(createSelectChain(student));

      const response = await request(app).post("/api/auth/login").send({
        email: "sara@example.com",
        password: "Candidate123!",
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.token).toEqual(expect.any(String));
      expect(student.comparePassword).toHaveBeenCalledWith("Candidate123!");
    });

    it("rejects invalid credentials", async () => {
      const student = {
        _id: "507f1f77bcf86cd799439013",
        comparePassword: jest.fn().mockResolvedValue(false),
      };

      Student.findOne.mockReturnValue(createSelectChain(student));

      const response = await request(app).post("/api/auth/login").send({
        email: "wrong@example.com",
        password: "bad-password",
      });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/invalid email or password/i);
    });
  });

  describe("GET /api/auth/me", () => {
    it("allows access to a protected route with a valid token", async () => {
      const student = {
        _id: "507f1f77bcf86cd799439014",
        fullName: "Protected User",
        email: "protected@example.com",
        role: "student",
        targetCountries: ["Canada"],
        interestedFields: ["Computer Science"],
        preferredIntake: "September",
        maxBudgetUsd: 22000,
        englishTest: { exam: "IELTS", score: 7 },
        profileComplete: true,
      };

      const token = jwt.sign({}, env.jwtSecret, {
        subject: student._id,
        expiresIn: "1d",
      });

      Student.findById.mockReturnValue(createSelectChain(student));

      const response = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user.email).toBe("protected@example.com");
    });

    it("rejects access without an authorization token", async () => {
      const response = await request(app).get("/api/auth/me");

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/token missing/i);
    });
  });
});
