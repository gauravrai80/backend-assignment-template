const request = require("supertest");
const jwt = require("jsonwebtoken");

jest.mock("../src/models/Application", () => ({
  create: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock("../src/models/Program", () => ({
  findById: jest.fn(),
}));

jest.mock("../src/models/Student", () => ({
  findById: jest.fn(),
}));

const env = require("../src/config/env");
const app = require("../src/app");
const Application = require("../src/models/Application");
const Program = require("../src/models/Program");
const Student = require("../src/models/Student");

function createLeanChain(result) {
  return {
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(result),
    }),
  };
}

function createSelectChain(result) {
  return {
    select: jest.fn().mockResolvedValue(result),
  };
}

function createPopulateChain(result) {
  const thirdPopulate = jest.fn().mockResolvedValue(result);
  const secondPopulate = jest.fn().mockReturnValue({ populate: thirdPopulate });
  const firstPopulate = jest.fn().mockReturnValue({ populate: secondPopulate });

  return {
    populate: firstPopulate,
  };
}

function createAuthHeader(userOverrides = {}) {
  const user = {
    _id: "507f1f77bcf86cd799439021",
    role: "student",
    ...userOverrides,
  };

  const token = jwt.sign({}, env.jwtSecret, {
    subject: user._id,
    expiresIn: "1d",
  });

  return {
    token,
    user,
  };
}

describe("Application workflow APIs", () => {
  const studentId = "507f1f77bcf86cd799439021";
  const otherStudentId = "507f1f77bcf86cd799439031";
  const programId = "507f1f77bcf86cd799439022";
  const universityId = "507f1f77bcf86cd799439023";
  const applicationId = "507f1f77bcf86cd799439024";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("POST /api/applications", () => {
    it("creates a new application successfully", async () => {
      const { token, user } = createAuthHeader({ _id: studentId });
      const populatedApplication = {
        _id: applicationId,
        student: { _id: studentId },
        status: "applied",
        intake: "September",
        statusHistory: [{ status: "applied", note: "Application submitted." }],
      };

      Student.findById
        .mockReturnValueOnce(createSelectChain(user))
        .mockReturnValueOnce(createLeanChain({ _id: studentId }));
      Program.findById.mockReturnValueOnce(
        createLeanChain({
          _id: programId,
          university: universityId,
          country: "Canada",
          intakes: ["September", "January"],
        })
      );
      Application.findOne.mockReturnValueOnce(createLeanChain(null));
      Application.create.mockResolvedValueOnce({ _id: applicationId });
      Application.findById.mockReturnValueOnce(createPopulateChain(populatedApplication));

      const response = await request(app)
        .post("/api/applications")
        .set("Authorization", `Bearer ${token}`)
        .send({
          studentId,
          programId,
          intake: "september",
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe("applied");
      expect(Application.create).toHaveBeenCalledWith(
        expect.objectContaining({
          student: studentId,
          program: programId,
          university: universityId,
          destinationCountry: "Canada",
          intake: "September",
          status: "applied",
        })
      );
    });

    it("prevents duplicate applications for the same user and program", async () => {
      const { token, user } = createAuthHeader({ _id: studentId });

      Student.findById
        .mockReturnValueOnce(createSelectChain(user))
        .mockReturnValueOnce(createLeanChain({ _id: studentId }));
      Program.findById.mockReturnValueOnce(
        createLeanChain({
          _id: programId,
          university: universityId,
          country: "Canada",
          intakes: ["September"],
        })
      );
      Application.findOne.mockReturnValueOnce(createLeanChain({ _id: applicationId }));

      const response = await request(app)
        .post("/api/applications")
        .set("Authorization", `Bearer ${token}`)
        .send({
          studentId,
          programId,
          intake: "September",
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/already exists/i);
    });

    it("rejects creating an application for another student", async () => {
      const { token, user } = createAuthHeader({ _id: studentId });

      Student.findById.mockReturnValueOnce(createSelectChain(user));

      const response = await request(app)
        .post("/api/applications")
        .set("Authorization", `Bearer ${token}`)
        .send({
          studentId: otherStudentId,
          programId,
          intake: "September",
        });

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/not allowed/i);
    });
  });

  describe("PATCH /api/applications/:id/status", () => {
    it("updates application status for a valid transition", async () => {
      const { token, user } = createAuthHeader({ _id: studentId });
      const applicationDocument = {
        _id: applicationId,
        student: studentId,
        status: "applied",
        canTransitionTo: jest.fn().mockReturnValue(true),
        addStatusHistory: jest.fn(),
        save: jest.fn().mockResolvedValue(undefined),
      };
      const populatedApplication = {
        _id: applicationId,
        student: { _id: studentId },
        status: "reviewed",
        statusHistory: [
          { status: "applied", note: "Application submitted." },
          { status: "reviewed", note: "Reviewed by admissions team." },
        ],
      };

      Student.findById.mockReturnValueOnce(createSelectChain(user));
      Application.findById
        .mockResolvedValueOnce(applicationDocument)
        .mockReturnValueOnce(createPopulateChain(populatedApplication));

      const response = await request(app)
        .patch(`/api/applications/${applicationId}/status`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          status: "reviewed",
          note: "Reviewed by admissions team.",
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(applicationDocument.addStatusHistory).toHaveBeenCalledWith(
        "reviewed",
        "Reviewed by admissions team."
      );
      expect(applicationDocument.save).toHaveBeenCalled();
    });

    it("rejects invalid status transitions", async () => {
      const { token, user } = createAuthHeader({ _id: studentId });
      const applicationDocument = {
        _id: applicationId,
        student: studentId,
        status: "applied",
        canTransitionTo: jest.fn().mockReturnValue(false),
      };

      Student.findById.mockReturnValueOnce(createSelectChain(user));
      Application.findById.mockResolvedValueOnce(applicationDocument);

      const response = await request(app)
        .patch(`/api/applications/${applicationId}/status`)
        .set("Authorization", `Bearer ${token}`)
        .send({ status: "accepted" });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/invalid status transition/i);
    });

    it("rejects an invalid application id before reaching Mongoose", async () => {
      const { token, user } = createAuthHeader({ _id: studentId });

      Student.findById.mockReturnValueOnce(createSelectChain(user));
      Application.findById.mockClear();

      const response = await request(app)
        .patch("/api/applications/not-a-valid-id/status")
        .set("Authorization", `Bearer ${token}`)
        .send({ status: "reviewed" });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/invalid application id/i);
      expect(Application.findById).not.toHaveBeenCalled();
    });
  });

  describe("GET /api/applications/:id/history", () => {
    it("returns the application status history", async () => {
      const { token, user } = createAuthHeader({ _id: studentId });
      const populatedApplication = {
        _id: applicationId,
        student: { _id: studentId },
        status: "reviewed",
        statusHistory: [
          { status: "applied", note: "Application submitted.", changedAt: "2026-01-01" },
          { status: "reviewed", note: "Reviewed by admissions.", changedAt: "2026-01-02" },
        ],
      };

      Student.findById.mockReturnValueOnce(createSelectChain(user));
      Application.findById.mockReturnValueOnce(createPopulateChain(populatedApplication));

      const response = await request(app)
        .get(`/api/applications/${applicationId}/history`)
        .set("Authorization", `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.currentStatus).toBe("reviewed");
      expect(response.body.data.statusHistory).toHaveLength(2);
    });

    it("rejects unauthenticated access", async () => {
      const response = await request(app).get(
        `/api/applications/${applicationId}/history`
      );

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/token missing/i);
    });
  });
});
