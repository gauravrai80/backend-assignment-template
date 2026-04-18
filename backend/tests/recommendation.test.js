const request = require("supertest");
const jwt = require("jsonwebtoken");

jest.mock("../src/models/Student", () => ({
  findById: jest.fn(),
}));

jest.mock("../src/services/recommendationService", () => ({
  buildProgramRecommendations: jest.fn(),
}));

const env = require("../src/config/env");
const app = require("../src/app");
const Student = require("../src/models/Student");
const { buildProgramRecommendations } = require("../src/services/recommendationService");

function createSelectChain(result) {
  return {
    select: jest.fn().mockResolvedValue(result),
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

describe("Recommendation APIs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns recommendations for the authenticated student", async () => {
    const { token, user } = createAuthHeader();
    const payload = {
      data: {
        student: { id: user._id, fullName: "Aarav Malhotra" },
        recommendations: [{ _id: "program-1", title: "Master of Applied Computing" }],
      },
      meta: {
        count: 1,
        limit: 5,
        pipeline: "mongodb-aggregation",
      },
    };

    Student.findById.mockReturnValueOnce(createSelectChain(user));
    buildProgramRecommendations.mockResolvedValueOnce(payload);

    const response = await request(app)
      .get(`/api/recommendations/${user._id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.recommendations).toHaveLength(1);
    expect(buildProgramRecommendations).toHaveBeenCalledWith(user._id, {
      limit: undefined,
    });
  });

  it("blocks students from accessing another student's recommendations", async () => {
    const { token, user } = createAuthHeader();

    Student.findById.mockReturnValueOnce(createSelectChain(user));

    const response = await request(app)
      .get("/api/recommendations/507f1f77bcf86cd799439031")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
    expect(response.body.message).toMatch(/not allowed/i);
    expect(buildProgramRecommendations).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated recommendation requests", async () => {
    const response = await request(app).get(
      "/api/recommendations/507f1f77bcf86cd799439021"
    );

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
    expect(response.body.message).toMatch(/token missing/i);
  });
});
