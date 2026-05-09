const dotenv = require("dotenv");

dotenv.config();

const required = ["MONGO_URI", "OPENAI_API_KEY"];

for (const key of required) {
  if (!process.env[key]) {
    // Keep running in dev, but surface missing env early.
    // Missing keys will fail at runtime in relevant routes.
    console.warn(`[env] Missing required environment variable: ${key}`);
  }
}

module.exports = {
  port: process.env.PORT || 5000,
  mongoUri: process.env.MONGO_URI || "",
  authSecret: process.env.AUTH_SECRET || "",
  mockLaunchSecret:
    process.env.MOCK_INTERVIEW_SHARED_SECRET || process.env.AUTH_SECRET || "",
  mockLaunchIssuer: process.env.MOCK_INTERVIEW_TOKEN_ISSUER || "module1-node-backend",
  mockLaunchAudience: process.env.MOCK_INTERVIEW_TOKEN_AUDIENCE || "aimockinterview",
  bridgeSecret: process.env.MOCK_INTERVIEW_BRIDGE_SECRET || "",
  openAiApiKey: process.env.OPENAI_API_KEY || "",
  deepgramApiKey: process.env.DEEPGRAM_API_KEY || "",
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  nodeEnv: process.env.NODE_ENV || "development",
};

