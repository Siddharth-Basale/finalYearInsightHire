const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { signAuthToken } = require("../utils/tokens");
const { nodeEnv } = require("../config/env");

function setAuthCookie(res, token) {
  res.cookie("auth_token", token, {
    httpOnly: true,
    secure: nodeEnv === "production",
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

async function signup(req, res) {
  const { name = "", email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required" });
  }

  const existing = await User.findOne({ email }).lean();
  if (existing) {
    return res.status(409).json({ message: "User with this email already exists" });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({ name, email, passwordHash });
  const token = signAuthToken({ id: String(user._id), email: user.email });
  setAuthCookie(res, token);

  return res.status(201).json({
    user: { id: String(user._id), name: user.name || "", email: user.email },
  });
}

async function signin(req, res) {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required" });
  }

  const user = await User.findOne({ email });
  if (!user) return res.status(401).json({ message: "Invalid email or password" });

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return res.status(401).json({ message: "Invalid email or password" });

  const token = signAuthToken({ id: String(user._id), email: user.email });
  setAuthCookie(res, token);

  return res.json({
    user: { id: String(user._id), name: user.name || "", email: user.email },
  });
}

function me(req, res) {
  return res.json({ user: req.launchUser || null });
}

function signout(req, res) {
  res.clearCookie("auth_token");
  return res.json({ message: "Signed out" });
}

module.exports = { signup, signin, me, signout };

