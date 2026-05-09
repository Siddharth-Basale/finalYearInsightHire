const jwt = require("jsonwebtoken");
const { mockLaunchSecret, mockLaunchIssuer, mockLaunchAudience, bridgeSecret } = require("../config/env");

function requireLaunchAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ message: "Missing launch token" });
    }

    if (!mockLaunchSecret) {
      return res.status(500).json({ message: "Launch auth secret is not configured" });
    }

    const decoded = jwt.verify(token, mockLaunchSecret, {
      issuer: mockLaunchIssuer,
      audience: mockLaunchAudience,
    });

    if (!decoded.candidateId || !decoded.module1UserId) {
      return res.status(401).json({ message: "Invalid launch token payload" });
    }

    req.launchUser = {
      candidateId: String(decoded.candidateId),
      module1UserId: String(decoded.module1UserId),
      email: decoded.email || "",
      name: decoded.name || "",
      role: decoded.role || "candidate",
    };
    return next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired launch token" });
  }
}

function requireBridgeSecret(req, res, next) {
  const headerSecret = req.headers["x-module1-bridge-secret"];
  if (!bridgeSecret || headerSecret !== bridgeSecret) {
    return res.status(401).json({ message: "Unauthorized bridge request" });
  }
  return next();
}

module.exports = { requireLaunchAuth, requireBridgeSecret };

