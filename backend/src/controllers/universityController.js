const Program = require("../models/Program");
const University = require("../models/University");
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
  const requestedField = query.sort || query.sortBy || "ranking";
  const requestedOrder = query.order || query.sortOrder || "asc";

  const sortField = requestedField || "ranking";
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

async function buildMatchingUniversityIds({ country, field, intake }) {
  if (!field && !intake) {
    return null;
  }

  const programFilters = {};

  if (country) {
    programFilters.country = buildExactMatch(country);
  }

  if (field) {
    programFilters.field = buildExactMatch(field);
  }

  if (intake) {
    programFilters.intakes = buildExactMatch(intake);
  }

  return Program.distinct("university", programFilters);
}

const listUniversities = asyncHandler(async (req, res) => {
  const { country, partnerType, q, scholarshipAvailable, field, intake } =
    req.query;

  const pageNumber = parsePositiveInteger(req.query.page, 1, "page");
  const requestedLimit = parsePositiveInteger(req.query.limit, 10, "limit");
  const pageSize = Math.min(requestedLimit, MAX_PAGE_SIZE);
  const { sortField, sortDirection } = parseSortOptions(req.query);
  const cacheKey = buildCacheKey("universities:list", req.query);
  const cachedPayload = await cacheService.get(cacheKey);

  if (cachedPayload) {
    return res.json(cachedPayload);
  }

  const universityFilters = {};

  if (country) {
    universityFilters.country = buildExactMatch(country);
  }

  if (partnerType) {
    universityFilters.partnerType = buildExactMatch(partnerType);
  }

  if (scholarshipAvailable === "true" || scholarshipAvailable === "false") {
    universityFilters.scholarshipAvailable = scholarshipAvailable === "true";
  } else if (scholarshipAvailable !== undefined) {
    throw new HttpError(
      400,
      "scholarshipAvailable must be either true or false."
    );
  }

  if (q) {
    const searchRegex = new RegExp(escapeRegex(q.trim()), "i");
    universityFilters.$or = [
      { name: searchRegex },
      { country: searchRegex },
      { city: searchRegex },
      { tags: searchRegex },
    ];
  }

  const matchingUniversityIds = await buildMatchingUniversityIds({
    country,
    field,
    intake,
  });

  if (matchingUniversityIds && matchingUniversityIds.length === 0) {
    return res.json({
      success: true,
      count: 0,
      page: pageNumber,
      data: [],
    });
  }

  if (matchingUniversityIds) {
    universityFilters._id = { $in: matchingUniversityIds };
  }

  const needsProgramLookup =
    sortField === "tuition" || Boolean(field) || Boolean(intake);

  const pipeline = [{ $match: universityFilters }];

  if (needsProgramLookup) {
    const lookupProgramFilters = [{ $eq: ["$university", "$$universityId"] }];

    if (field) {
      lookupProgramFilters.push({ $regexMatch: { input: "$field", regex: buildExactMatch(field) } });
    }

    if (intake) {
      lookupProgramFilters.push({
        $gt: [
          {
            $size: {
              $filter: {
                input: "$intakes",
                as: "intake",
                cond: {
                  $regexMatch: {
                    input: "$$intake",
                    regex: buildExactMatch(intake),
                  },
                },
              },
            },
          },
          0,
        ],
      });
    }

    pipeline.push(
      {
        $lookup: {
          from: "programs",
          let: { universityId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: lookupProgramFilters,
                },
              },
            },
            {
              $project: {
                tuitionFeeUsd: 1,
              },
            },
          ],
          as: "matchedPrograms",
        },
      },
      {
        $addFields: {
          minTuitionUsd: { $min: "$matchedPrograms.tuitionFeeUsd" },
          sortTuition: {
            $ifNull: [{ $min: "$matchedPrograms.tuitionFeeUsd" }, LARGE_SORT_VALUE],
          },
          ranking: {
            $cond: [
              { $gt: [{ $ifNull: ["$qsRanking", 0] }, 0] },
              "$qsRanking",
              LARGE_SORT_VALUE,
            ],
          },
        },
      }
    );

    if (field || intake) {
      pipeline.push({
        $match: {
          $expr: {
            $gt: [{ $size: "$matchedPrograms" }, 0],
          },
        },
      });
    }
  } else {
    pipeline.push({
      $addFields: {
        ranking: {
          $cond: [
            { $gt: [{ $ifNull: ["$qsRanking", 0] }, 0] },
            "$qsRanking",
            LARGE_SORT_VALUE,
          ],
        },
      },
    });
  }

  const sortStage =
    sortField === "tuition"
      ? {
          sortTuition: sortDirection,
          ranking: 1,
          _id: 1,
        }
      : {
          ranking: sortDirection,
          popularScore: -1,
          _id: 1,
        };

  pipeline.push(
    { $sort: sortStage },
    {
      $facet: {
        metadata: [{ $count: "total" }],
        data: [
          { $skip: (pageNumber - 1) * pageSize },
          { $limit: pageSize },
          {
            $project: {
              matchedPrograms: 0,
              ranking: 0,
              sortTuition: 0,
            },
          },
        ],
      },
    }
  );

  const [result] = await University.aggregate(pipeline);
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

const listPopularUniversities = asyncHandler(async (req, res) => {
  const cacheKey = "popular-universities";
  const cachedPayload = await cacheService.get(cacheKey);

  if (cachedPayload) {
    return res.json({
      success: true,
      data: cachedPayload,
      meta: {
        cache: "hit",
      },
    });
  }

  const universities = await University.find()
    .sort({ popularScore: -1, qsRanking: 1 })
    .limit(6)
    .lean();

  await cacheService.set(cacheKey, universities);

  res.json({
    success: true,
    data: universities,
    meta: {
      cache: "miss",
    },
  });
});

module.exports = {
  listPopularUniversities,
  listUniversities,
};
