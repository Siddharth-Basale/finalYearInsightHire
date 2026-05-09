const mongoose = require("mongoose");
const { mongoUri } = require("./env");

async function connectDb() {
  if (!mongoUri) {
    throw new Error("MONGO_URI is not configured");
  }
  await mongoose.connect(mongoUri);
}

module.exports = { connectDb };

