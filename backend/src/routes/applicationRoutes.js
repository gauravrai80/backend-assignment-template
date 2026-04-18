const express = require("express");

const {
  createApplication,
  getApplicationHistory,
  listApplications,
  updateApplicationStatus,
} = require("../controllers/applicationController");
const { requireAuth } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(requireAuth);

router.get("/", listApplications);
router.post("/", createApplication);
router.patch("/:id/status", updateApplicationStatus);
router.get("/:id/history", getApplicationHistory);

module.exports = router;
