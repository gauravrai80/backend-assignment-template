const Program = require("../models/Program");
const cacheService = require("../services/cacheService");
const asyncHandler = require("../utils/asyncHandler");
const HttpError = require("../utils/httpError");

const MAX_PAGE_SIZE = 50;
const ALLOWED_SORT_FIELDS = new Set(["ranking", "tuition"]);
const ALLOWED_SORT_ORDERS = new Set(["asc", "desc"]);
const LARGE_SORT_VALUE = 2147483647;

function buildCacheKey(prefix, query) {
  return `${prefix}:${JSON.stringify(query)}`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildExactMatch(value) {
  return new RegExp(`^${escapeRegex(value.trim())}$`, "i");
}

function parsePositiveInteger(value, fallback, fieldName) {
  if (value === undefined) {
    return fallback;
  }

  const parsedValue = Number(value);

  if (!Number.isInteger(parsedValue) || parsedValue < 1) {
    throw new HttpError(400, `${fieldName} must be a positive integer.`);
  }

  return parsedValue;
}

function parseSortOptions(query) {
  const legacySortBy = query.sortBy;
  const requestedField =
    query.sort ||
    (legacySortBy === "tuitionAsc" || legacySortBy === "tuitionDesc"
      ? "tuition"
      : legacySortBy === "ranking" || legacySortBy === "rankingDesc"
        ? "ranking"
        : legacySortBy);
  const requestedOrder =
    query.order ||
    query.sortOrder ||
    (legacySortBy === "tuitionDesc" || legacySortBy === "rankingDesc"
      ? "desc"
      : legacySortBy === "tuitionAsc" || legacySortBy === "ranking"
        ? "asc"
        : "asc");

  const sortField = requestedField || "tuition";
  const sortOrder = requestedOrder.toLowerCase();

  if (!ALLOWED_SORT_FIELDS.has(sortField)) {
    throw new HttpError(
      400,
      `sort must be one of: ${Array.from(ALLOWED_SORT_FIELDS).join(", ")}.`
    );
  }

  if (!ALLOWED_SORT_ORDERS.has(sortOrder)) {
    throw new HttpError(400, "sortOrder must be either asc or desc.");
  }

  return {
    sortField,
    sortDirection: sortOrder === "desc" ? -1 : 1,
  };
}

const listPrograms = asyncHandler(async (req, res) => {
  const {
    country,
    degreeLevel,
    intake,
    field,
    q,
    maxTuition,
    scholarshipAvailable,
  } = req.query;

  const pageNumber = parsePositiveInteger(req.query.page, 1, "page");
  const requestedLimit = parsePositiveInteger(req.query.limit, 10, "limit");
  const pageSize = Math.min(requestedLimit, MAX_PAGE_SIZE);
  const { sortField, sortDirection } = parseSortOptions(req.query);
  const cacheKey = buildCacheKey("programs:list", req.query);
  const cachedPayload = await cacheService.get(cacheKey);

  if (cachedPayload) {
    return res.json(cachedPayload);
  }

  const matchStage = {};

  if (country) {
    matchStage.country = buildExactMatch(country);
  }

  if (degreeLevel) {
    matchStage.degreeLevel = buildExactMatch(degreeLevel);
  }

  if (field) {
    matchStage.field = buildExactMatch(field);
  }

  if (intake) {
    matchStage.intakes = buildExactMatch(intake);
  }

  if (maxTuition !== undefined) {
    const parsedMaxTuition = Number(maxTuition);

    if (Number.isNaN(parsedMaxTuition) || parsedMaxTuition < 0) {
      throw new HttpError(400, "maxTuition must be a valid non-negative number.");
    }

    matchStage.tuitionFeeUsd = { $lte: parsedMaxTuition };
  }

  if (scholarshipAvailable === "true" || scholarshipAvailable === "false") {
    matchStage.scholarshipAvailable = scholarshipAvailable === "true";
  } else if (scholarshipAvailable !== undefined) {
    throw new HttpError(
      400,
      "scholarshipAvailable must be either true or false."
    );
  }

  if (q) {
    const searchRegex = new RegExp(escapeRegex(q.trim()), "i");
    matchStage.$or = [
      { title: searchRegex },
      { universityName: searchRegex },
      { field: searchRegex },
    ];
  }

  const pipeline = [{ $match: matchStage }];

  if (sortField === "ranking") {
    pipeline.push(
      {
        $lookup: {
          from: "universities",
          localField: "university",
          foreignField: "_id",
          as: "universityDetails",
        },
      },
      {
        $addFields: {
          ranking: {
            $cond: [
              { $gt: [{ $ifNull: [{ $first: "$universityDetails.qsRanking" }, 0] }, 0] },
              { $first: "$universityDetails.qsRanking" },
              LARGE_SORT_VALUE,
            ],
          },
        },
      }
    );
  }

  pipeline.push(
    {
      $sort:
        sortField === "ranking"
          ? { ranking: sortDirection, tuitionFeeUsd: 1, _id: 1 }
          : { tuitionFeeUsd: sortDirection, _id: 1 },
    },
    {
      $facet: {
        metadata: [{ $count: "total" }],
        data: [
          { $skip: (pageNumber - 1) * pageSize },
          { $limit: pageSize },
          {
            $project: {
              universityDetails: 0,
              ranking: 0,
            },
          },
        ],
      },
    }
  );

  const [result] = await Program.aggregate(pipeline);
  const total = result.metadata[0]?.total || 0;

  const payload = {
    success: true,
    count: total,
    page: pageNumber,
    data: result.data,
  };

  await cacheService.set(cacheKey, payload);

  res.json(payload);
});

module.exports = {
  listPrograms,
};
