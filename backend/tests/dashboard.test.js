const request = require("supertest");
const jwt = require("jsonwebtoken");

jest.mock("../src/models/Application", () => ({
  aggregate: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock("../src/models/Program", () => ({
  countDocuments: jest.fn(),
}));

jest.mock("../src/models/Student", () => ({
  countDocuments: jest.fn(),
  findById: jest.fn(),
}));

jest.mock("../src/services/cacheService", () => ({
  get: jest.fn(),
  set: jest.fn(),
}));

const env = require("../src/config/env");
const app = require("../src/app");
const Application = require("../src/models/Application");
const Program = require("../src/models/Program");
const Student = require("../src/models/Student");
const cacheService = require("../src/services/cacheService");

function createSelectChain(result) {
  return {
    select: jest.fn().mockResolvedValue(result),
  };
}

function createAuthHeader(userOverrides = {}) {
  const user = {
    _id: "507f1f77bcf86cd799439023",
    role: "counselor",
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

describe("Dashboard APIs", () => {
  it("returns cached dashboard data without re-running aggregates", async () => {
    const { token, user } = createAuthHeader();
    const cachedPayload = {
      totalStudents: 3,
      totalPrograms: 8,
      totalApplications: 2,
      statusBreakdown: [{ _id: "applied", count: 1 }],
      topCountries: [{ _id: "Canada", count: 1 }],
    };

    Student.findById.mockReturnValueOnce(createSelectChain(user));
    cacheService.get.mockResolvedValueOnce(cachedPayload);

    const response = await request(app)
      .get("/api/dashboard/overview")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(cachedPayload);
    expect(response.body.meta.cache).toBe("hit");
    expect(Student.countDocuments).not.toHaveBeenCalled();
    expect(Application.aggregate).not.toHaveBeenCalled();
  });

  it("builds and caches dashboard data on a cache miss", async () => {
    const { token, user } = createAuthHeader();

    Student.findById.mockReturnValueOnce(createSelectChain(user));
    cacheService.get.mockResolvedValueOnce(null);
    Student.countDocuments.mockResolvedValueOnce(3);
    Program.countDocuments.mockResolvedValueOnce(8);
    Application.countDocuments.mockResolvedValueOnce(2);
    Application.aggregate
      .mockResolvedValueOnce([{ _id: "applied", count: 1 }, { _id: "reviewed", count: 1 }])
      .mockResolvedValueOnce([{ _id: "Canada", count: 2 }]);

    const response = await request(app)
      .get("/api/dashboard/overview")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.meta.cache).toBe("miss");
    expect(response.body.data.totalPrograms).toBe(8);
    expect(cacheService.set).toHaveBeenCalledWith(
      "dashboard-overview",
      expect.objectContaining({
        totalStudents: 3,
        totalPrograms: 8,
        totalApplications: 2,
      })
    );
  });
});
