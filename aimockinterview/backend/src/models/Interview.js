const mongoose = require("mongoose");

const interviewSchema = new mongoose.Schema(
  {
    mockId: { type: String, required: true, unique: true, index: true },
    candidateId: { type: String, required: true, index: true },
    module1UserId: { type: String, required: true, index: true },
    createdByName: { type: String, default: "" },
    createdByEmail: { type: String, required: true, index: true },
    jobPosition: { type: String, required: true },
    jobDesc: { type: String, required: true },
    jobExperience: { type: String, required: true },
    questionsJson: { type: Array, required: true, default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Interview1", interviewSchema);

