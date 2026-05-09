const OpenAI = require("openai");
const { openAiApiKey } = require("../config/env");

const openai = new OpenAI({ apiKey: openAiApiKey });

function extractText(response) {
  return (
    response.output
      ?.flatMap((item) => item.content || [])
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join(" ")
      .trim() || ""
  );
}

function extractJson(text) {
  const cleaned = text.replace(/```json|```/g, "").trim();
  const match = cleaned.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
  if (!match) throw new Error("Model did not return valid JSON");
  return JSON.parse(match[0]);
}

async function generateInterviewQuestions({ jobPosition, jobDescription, jobExperience }) {
  const prompt = `
You are an interview preparation assistant.

Given:
- Job position: ${jobPosition}
- Job description / tech stack: ${jobDescription}
- Years of experience: ${jobExperience}

Generate exactly 5 interview questions and answers in STRICT JSON format ONLY.
Respond with a JSON array with this shape:
[
  { "question": "...", "answer": "..." }
]
No markdown and no extra text.
`;

  const response = await openai.responses.create({
    model: "gpt-4.1-mini",
    input: prompt,
  });

  return extractJson(extractText(response));
}

async function generateAnswerFeedback({ question, userAnswer }) {
  const prompt = `
Question: ${question}
User Answer: ${userAnswer}

Return STRICT JSON only:
{ "rating": "<0-10>", "feedback": "<short improvement feedback>" }
`;

  const response = await openai.responses.create({
    model: "gpt-4.1-mini",
    input: prompt,
  });

  return extractJson(extractText(response));
}

module.exports = { generateInterviewQuestions, generateAnswerFeedback };

