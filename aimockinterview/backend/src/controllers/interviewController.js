const { v4: uuidv4 } = require("uuid");
const Interview = require("../models/Interview");
const { generateInterviewQuestions } = require("../services/openaiService");

async function createInterview(req, res) {
  const { jobPosition, jobDescription, jobExperience } = req.body || {};
  if (!jobPosition || !jobDescription || !jobExperience) {
    return res.status(400).json({ message: "Missing interview input fields" });
  }

  const questionsJson = await generateInterviewQuestions({
    jobPosition,
    jobDescription,
    jobExperience,
  });

  const interview = await Interview.create({
    mockId: uuidv4(),
    candidateId: req.launchUser.candidateId,
    module1UserId: req.launchUser.module1UserId,
    createdByName: req.launchUser.name || "",
    createdByEmail: req.launchUser.email || "unknown@module1.local",
    jobPosition,
    jobDesc: jobDescription,
    jobExperience,
    questionsJson,
  });

  return res.status(201).json({
    interview: {
      mockId: interview.mockId,
      candidateId: interview.candidateId,
      module1UserId: interview.module1UserId,
      createdByName: interview.createdByName,
      jobPosition: interview.jobPosition,
      jobDesc: interview.jobDesc,
      jobExperience: interview.jobExperience,
      questionsJson: interview.questionsJson,
      createdAt: interview.createdAt,
    },
  });
}

async function listInterviews(req, res) {
  const interviews = await Interview.find({
    candidateId: req.launchUser.candidateId,
    module1UserId: req.launchUser.module1UserId,
  })
    .sort({ createdAt: -1 })
    .lean();
  return res.json({ interviews });
}

async function getInterview(req, res) {
  const { mockId } = req.params;
  const interview = await Interview.findOne({
    mockId,
    candidateId: req.launchUser.candidateId,
    module1UserId: req.launchUser.module1UserId,
  }).lean();
  if (!interview) return res.status(404).json({ message: "Interview not found" });
  return res.json({ interview });
}

async function deleteInterview(req, res) {
  const { mockId } = req.params;
  const result = await Interview.deleteOne({
    mockId,
    candidateId: req.launchUser.candidateId,
    module1UserId: req.launchUser.module1UserId,
  });
  if (!result.deletedCount) {
    return res.status(404).json({ message: "Interview not found" });
  }
  return res.json({ message: "Interview deleted" });
}

async function listInterviewsByCandidate(req, res) {
  const { candidateId } = req.params;
  const query = { candidateId: String(candidateId) };

  if (req.launchUser) {
    if (req.launchUser.candidateId !== String(candidateId)) {
      return res.status(403).json({ message: "Forbidden candidate access" });
    }
    query.module1UserId = req.launchUser.module1UserId;
  }

  const interviews = await Interview.find(query).sort({ createdAt: -1 }).lean();
  return res.json({ interviews });
}

module.exports = {
  createInterview,
  listInterviews,
  getInterview,
  deleteInterview,
  listInterviewsByCandidate,
};

