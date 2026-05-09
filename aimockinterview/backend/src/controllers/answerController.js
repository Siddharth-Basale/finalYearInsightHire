const Answer = require("../models/Answer");
const Interview = require("../models/Interview");
const { generateAnswerFeedback } = require("../services/openaiService");

async function saveAnswer(req, res) {
  const { mockIdRef, question, correctAns = "", userAns } = req.body || {};
  if (!mockIdRef || !question || !userAns) {
    return res.status(400).json({ message: "Missing answer payload fields" });
  }

  const interview = await Interview.findOne({
    mockId: mockIdRef,
    candidateId: req.launchUser.candidateId,
    module1UserId: req.launchUser.module1UserId,
  }).lean();
  if (!interview) {
    return res.status(404).json({ message: "Interview not found" });
  }

  const feedback = await generateAnswerFeedback({ question, userAnswer: userAns });

  const answer = await Answer.create({
    mockIdRef,
    candidateId: req.launchUser.candidateId,
    module1UserId: req.launchUser.module1UserId,
    userName: req.launchUser.name || "",
    userEmail: req.launchUser.email || "unknown@module1.local",
    question,
    correctAns,
    userAns,
    feedback: feedback.feedback || "",
    rating: String(feedback.rating || ""),
  });

  return res.status(201).json({ answer });
}

async function listAnswersByInterview(req, res) {
  const { mockId } = req.params;
  const answers = await Answer.find({
    mockIdRef: mockId,
    candidateId: req.launchUser.candidateId,
    module1UserId: req.launchUser.module1UserId,
  })
    .sort({ createdAt: 1 })
    .lean();
  return res.json({ answers });
}

module.exports = { saveAnswer, listAnswersByInterview };

