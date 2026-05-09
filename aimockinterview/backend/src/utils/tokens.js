const jwt = require("jsonwebtoken");
const { authSecret } = require("../config/env");

function signAuthToken(payload) {
  if (!authSecret) {
    throw new Error("AUTH_SECRET is not configured");
  }
  return jwt.sign(payload, authSecret, { expiresIn: "7d" });
}

function verifyAuthToken(token) {
  if (!authSecret) {
    throw new Error("AUTH_SECRET is not configured");
  }
  return jwt.verify(token, authSecret);
}

module.exports = { signAuthToken, verifyAuthToken };

