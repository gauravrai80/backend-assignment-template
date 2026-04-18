const asyncHandler = require("../utils/asyncHandler");
const HttpError = require("../utils/httpError");
const { buildProgramRecommendations } = require("../services/recommendationService");

const getRecommendations = asyncHandler(async (req, res) => {
  const { studentId } = req.params;

  if (
    req.user.role !== "counselor" &&
    req.user._id.toString() !== studentId.toString()
  ) {
    throw new HttpError(403, "You are not allowed to access these recommendations.");
  }

  const payload = await buildProgramRecommendations(studentId, {
    limit: req.query.limit,
  });

  res.json({
    success: true,
    ...payload,
  });
});

module.exports = {
  getRecommendations,
};
