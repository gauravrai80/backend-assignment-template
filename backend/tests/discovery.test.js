const request = require("supertest");

jest.mock("../src/models/Program", () => ({
  aggregate: jest.fn(),
  distinct: jest.fn(),
}));

jest.mock("../src/models/University", () => ({
  aggregate: jest.fn(),
  find: jest.fn(),
}));

jest.mock("../src/services/cacheService", () => ({
  get: jest.fn(),
  set: jest.fn(),
}));

const app = require("../src/app");
const Program = require("../src/models/Program");
const University = require("../src/models/University");
const cacheService = require("../src/services/cacheService");

function createLeanChain(result) {
  return {
    sort: jest.fn().mockReturnValue({
      limit: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(result),
      }),
    }),
  };
}

describe("Discovery APIs", () => {
  it("returns cached program listings without hitting MongoDB again", async () => {
    const cachedPayload = {
      success: true,
      count: 1,
      page: 1,
      data: [{ _id: "program-1", title: "MSc Business Analytics" }],
    };

    cacheService.get.mockResolvedValueOnce(cachedPayload);

    const response = await request(app).get("/api/programs?country=UAE&limit=5");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(cachedPayload);
    expect(Program.aggregate).not.toHaveBeenCalled();
  });

  it("rejects invalid sort fields for programs", async () => {
    const response = await request(app).get("/api/programs?sort=unknown");

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.message).toMatch(/sort must be one of/i);
  });

  it("returns popular universities and annotates cache misses", async () => {
    const universities = [
      { _id: "uni-1", name: "University of Windsor", popularScore: 88 },
      { _id: "uni-2", name: "Deakin University", popularScore: 86 },
    ];

    cacheService.get.mockResolvedValueOnce(null);
    University.find.mockReturnValueOnce(createLeanChain(universities));

    const response = await request(app).get("/api/universities/popular");

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(universities);
    expect(response.body.meta.cache).toBe("miss");
    expect(cacheService.set).toHaveBeenCalledWith("popular-universities", universities);
  });
});
