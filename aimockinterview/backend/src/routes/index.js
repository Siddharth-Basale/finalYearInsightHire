const express = require("express");
const authRoutes = require("./authRoutes");
const interviewRoutes = require("./interviewRoutes");
const answerRoutes = require("./answerRoutes");

const router = express.Router();

router.get("/health", (_req, res) => res.json({ ok: true }));
router.use("/auth", authRoutes);
router.use("/interviews", interviewRoutes);
router.use("/answers", answerRoutes);

module.exports = router;

