const mongoose = require("mongoose");

const answerSchema = new mongoose.Schema(
  {
    mockIdRef: { type: String, required: true, index: true },
    candidateId: { type: String, required: true, index: true },
    module1UserId: { type: String, required: true, index: true },
    userName: { type: String, default: "" },
    userEmail: { type: String, required: true, index: true },
    question: { type: String, required: true },
    correctAns: { type: String, default: "" },
    userAns: { type: String, default: "" },
    feedback: { type: String, default: "" },
    rating: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Answer", answerSchema);

