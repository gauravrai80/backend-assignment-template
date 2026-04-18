const mongoose = require("mongoose");

const Program = require("../models/Program");
const Student = require("../models/Student");
const HttpError = require("../utils/httpError");

const DEFAULT_RECOMMENDATION_LIMIT = 5;
const MAX_RECOMMENDATION_LIMIT = 10;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeStringList(values = []) {
  return values
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => value.trim().toLowerCase());
}

function parseRecommendationLimit(rawLimit) {
  if (rawLimit === undefined) {
    return DEFAULT_RECOMMENDATION_LIMIT;
  }

  const parsedLimit = Number(rawLimit);

  if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
    throw new HttpError(400, "limit must be a positive integer.");
  }

  return Math.min(parsedLimit, MAX_RECOMMENDATION_LIMIT);
}

function buildCandidateMatch(student, normalizedCountries, normalizedFields) {
  const candidateFilters = [];

  if (normalizedCountries.length > 0) {
    candidateFilters.push({
      country: {
        $in: normalizedCountries.map(
          (country) => new RegExp(`^${escapeRegex(country)}$`, "i")
        ),
      },
    });
  }

  if (normalizedFields.length > 0) {
    candidateFilters.push({
      $or: normalizedFields.map((field) => ({
        field: { $regex: escapeRegex(field), $options: "i" },
      })),
    });
  }

  if (student.preferredIntake?.trim()) {
    candidateFilters.push({
      intakes: new RegExp(`^${escapeRegex(student.preferredIntake.trim())}$`, "i"),
    });
  }

  if (typeof student.maxBudgetUsd === "number" && student.maxBudgetUsd > 0) {
    candidateFilters.push({
      tuitionFeeUsd: { $lte: student.maxBudgetUsd * 1.2 },
    });
  }

  if (
    typeof student.englishTest?.score === "number" &&
    student.englishTest.score > 0
  ) {
    candidateFilters.push({
      minimumIelts: { $lte: student.englishTest.score + 0.5 },
    });
  }

  if (candidateFilters.length === 0) {
    return {};
  }

  return { $or: candidateFilters };
}

function buildRecommendationPipeline(student, limit) {
  const normalizedCountries = normalizeStringList(student.targetCountries);
  const normalizedFields = normalizeStringList(student.interestedFields);
  const normalizedFieldPatterns = normalizedFields.map((field) => escapeRegex(field));
  const preferredIntake = student.preferredIntake?.trim().toLowerCase() || "";
  const maxBudgetUsd =
    typeof student.maxBudgetUsd === "number" ? student.maxBudgetUsd : 0;
  const ieltsScore =
    typeof student.englishTest?.score === "number" ? student.englishTest.score : 0;

  const pipeline = [
    {
      $match: buildCandidateMatch(student, normalizedCountries, normalizedFields),
    },
    {
      $addFields: {
        normalizedCountry: { $toLower: "$country" },
        normalizedField: { $toLower: "$field" },
        normalizedIntakes: {
          $map: {
            input: "$intakes",
            as: "intake",
            in: { $toLower: "$$intake" },
          },
        },
      },
    },
    {
      $addFields: {
        countryMatch: { $in: ["$normalizedCountry", normalizedCountries] },
        fieldMatch: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: normalizedFieldPatterns,
                  as: "preferredField",
                  cond: {
                    $regexMatch: {
                      input: "$normalizedField",
                      regex: "$$preferredField",
                    },
                  },
                },
              },
            },
            0,
          ],
        },
        intakeMatch: preferredIntake
          ? { $in: [preferredIntake, "$normalizedIntakes"] }
          : false,
        budgetMatch: maxBudgetUsd > 0 ? { $lte: ["$tuitionFeeUsd", maxBudgetUsd] } : false,
        closeBudgetMatch:
          maxBudgetUsd > 0
            ? {
                $and: [
                  { $gt: ["$tuitionFeeUsd", maxBudgetUsd] },
                  { $lte: ["$tuitionFeeUsd", maxBudgetUsd * 1.15] },
                ],
              }
            : false,
        ieltsMatch: ieltsScore > 0 ? { $lte: ["$minimumIelts", ieltsScore] } : false,
        closeIeltsMatch:
          ieltsScore > 0
            ? {
                $and: [
                  { $gt: ["$minimumIelts", ieltsScore] },
                  { $lte: ["$minimumIelts", ieltsScore + 0.5] },
                ],
              }
            : false,
      },
    },
    {
      $addFields: {
        matchScore: {
          $add: [
            { $cond: ["$countryMatch", 35, 0] },
            { $cond: ["$fieldMatch", 30, 0] },
            { $cond: ["$budgetMatch", 20, { $cond: ["$closeBudgetMatch", 8, 0] }] },
            { $cond: ["$intakeMatch", 10, 0] },
            { $cond: ["$ieltsMatch", 5, { $cond: ["$closeIeltsMatch", 2, 0] }] },
          ],
        },
        reasons: {
          $concatArrays: [
            { $cond: ["$countryMatch", [{ $concat: ["Preferred country match: ", "$country"] }], []] },
            { $cond: ["$fieldMatch", [{ $concat: ["Field alignment: ", "$field"] }], []] },
            {
              $cond: [
                "$budgetMatch",
                ["Within budget range"],
                {
                  $cond: ["$closeBudgetMatch", ["Slightly above budget but still relevant"], []],
                },
              ],
            },
            {
              $cond: [
                "$intakeMatch",
                [{ $concat: ["Preferred intake available: ", student.preferredIntake || ""] }],
                [],
              ],
            },
            {
              $cond: [
                "$ieltsMatch",
                ["IELTS score meets requirement"],
                {
                  $cond: ["$closeIeltsMatch", ["IELTS score is close to requirement"], []],
                },
              ],
            },
          ],
        },
      },
    },
    {
      $match: {
        matchScore: { $gt: 0 },
      },
    },
    {
      $sort: {
        matchScore: -1,
        scholarshipAvailable: -1,
        tuitionFeeUsd: 1,
        minimumIelts: 1,
        _id: 1,
      },
    },
    {
      $limit: limit,
    },
    {
      $project: {
        normalizedCountry: 0,
        normalizedField: 0,
        normalizedIntakes: 0,
        countryMatch: 0,
        fieldMatch: 0,
        intakeMatch: 0,
        budgetMatch: 0,
        closeBudgetMatch: 0,
        ieltsMatch: 0,
        closeIeltsMatch: 0,
      },
    },
  ];

  return pipeline;
}

async function buildProgramRecommendations(studentId, options = {}) {
  if (!mongoose.Types.ObjectId.isValid(studentId)) {
    throw new HttpError(400, "Invalid student id.");
  }

  const student = await Student.findById(studentId)
    .select(
      "fullName targetCountries interestedFields preferredIntake maxBudgetUsd englishTest"
    )
    .lean();

  if (!student) {
    throw new HttpError(404, "Student not found.");
  }

  const limit = parseRecommendationLimit(options.limit);
  const pipeline = buildRecommendationPipeline(student, limit);
  const recommendations = await Program.aggregate(pipeline);

  return {
    data: {
      student: {
        id: student._id,
        fullName: student.fullName,
        targetCountries: student.targetCountries || [],
        interestedFields: student.interestedFields || [],
        preferredIntake: student.preferredIntake || "",
        maxBudgetUsd: student.maxBudgetUsd || 0,
        englishTest: student.englishTest || { exam: "IELTS", score: 0 },
      },
      recommendations,
    },
    meta: {
      count: recommendations.length,
      limit,
      pipeline: "mongodb-aggregation",
    },
  };
}

module.exports = {
  buildProgramRecommendations,
  buildRecommendationPipeline,
};
