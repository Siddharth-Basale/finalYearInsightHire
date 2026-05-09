const express = require("express");
const { saveAnswer } = require("../controllers/answerController");
const { requireLaunchAuth } = require("../middleware/auth");

const router = express.Router();

router.use(requireLaunchAuth);
router.post("/", saveAnswer);

module.exports = router;

