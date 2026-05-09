const express = require("express");
const {
  createInterview,
  listInterviews,
  getInterview,
  deleteInterview,
  listInterviewsByCandidate,
} = require("../controllers/interviewController");
const { listAnswersByInterview } = require("../controllers/answerController");
const { requireLaunchAuth, requireBridgeSecret } = require("../middleware/auth");

const router = express.Router();

router.get("/bridge/candidate/:candidateId", requireBridgeSecret, listInterviewsByCandidate);

router.use(requireLaunchAuth);
router.post("/", createInterview);
router.get("/", listInterviews);
router.get("/candidate/:candidateId", listInterviewsByCandidate);
router.get("/:mockId", getInterview);
router.delete("/:mockId", deleteInterview);
router.get("/:mockId/answers", listAnswersByInterview);

module.exports = router;

