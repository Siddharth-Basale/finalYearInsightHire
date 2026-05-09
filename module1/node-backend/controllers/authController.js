// controllers/authController.js
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'your-fallback-secret-key';
const JWT_EXPIRES_IN = '7d';
const MOCK_INTERVIEW_SHARED_SECRET =
  process.env.MOCK_INTERVIEW_SHARED_SECRET || process.env.AUTH_SECRET || JWT_SECRET;
const MOCK_INTERVIEW_TOKEN_TTL = process.env.MOCK_INTERVIEW_TOKEN_TTL || "10m";
const MOCK_INTERVIEW_TOKEN_ISSUER = process.env.MOCK_INTERVIEW_TOKEN_ISSUER || "module1-node-backend";
const MOCK_INTERVIEW_TOKEN_AUDIENCE = process.env.MOCK_INTERVIEW_TOKEN_AUDIENCE || "aimockinterview";
const recentLogins = new Map();
const LOGIN_COOLDOWN = 5000; // 5 seconds

// Generate JWT token
const generateToken = (userId) => {
  return jwt.sign(
    { userId }, 
    JWT_SECRET, 
    { expiresIn: JWT_EXPIRES_IN }
  );
};

// controllers/authController.js - ADD DEBUG ENDPOINT
export const checkCookies = async (req, res) => {
  try {
    console.log("🍪 Checking cookies in request:", req.cookies);
    console.log("📋 Request headers:", {
      cookie: req.headers.cookie,
      origin: req.headers.origin,
      host: req.headers.host
    });

    return res.json({
      cookiesPresent: !!req.cookies.token,
      allCookies: req.cookies,
      headers: {
        cookie: req.headers.cookie,
        origin: req.headers.origin,
      }
    });
  } catch (error) {
    console.error("Check cookies error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

export const setTestCookie = async (req, res) => {
  try {
    res.cookie("test_cookie", "hello_world", {
      httpOnly: false, // ✅ Make it visible to JavaScript for testing
      secure: false,
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000,
      path: '/',
    });

    return res.json({ message: "Test cookie set" });
  } catch (error) {
    console.error("Set test cookie error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

// controllers/authController.js
export const loginUser = async (req, res) => {
  try {
    if (!req.user || !req.clerkUser) {
      return res.status(401).json({ error: "Authentication failed" });
    }

    const user = req.user;
    const userId = user._id.toString();
    
    // ✅ PREVENT RAPID SUCCESSIVE LOGINS
    const now = Date.now();
    const lastLogin = recentLogins.get(userId);
    
    if (lastLogin && (now - lastLogin) < LOGIN_COOLDOWN) {
      console.log("🚫 Preventing rapid successive login for user:", userId);
      // Still return success but don't set new cookie
      return res.json({
        message: "Login successful (cached)",
        user: {
          id: user._id,
          clerk_id: user.clerkId,
          username: user.username,
          email: user.email,
          user_type: user.userType,
        },
        cached: true
      });
    }
    
    // Update last login time
    recentLogins.set(userId, now);

    const jwtToken = generateToken(userId);

    console.log("🔍 Login request details:", {
      origin: req.headers.origin,
      host: req.headers.host,
      userAgent: req.headers['user-agent'],
      userId: userId
    });

    const cookieOptions = {
      httpOnly: true,
      secure: false,
      sameSite: "lax", 
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    };

    console.log("🍪 Setting cookie with options:", cookieOptions);

    res.cookie("token", jwtToken, cookieOptions);

    // Clean up old entries from recentLogins map
    setTimeout(() => {
      recentLogins.delete(userId);
    }, LOGIN_COOLDOWN * 2);

    return res.json({
      message: "Login successful",
      user: {
        id: user._id,
        clerk_id: user.clerkId,
        username: user.username,
        email: user.email,
        user_type: user.userType,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

export const getCurrentUser = async (req, res) => {
  try {
    if (!req.user || !req.clerkUser) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    
    const user = req.user;
    res.json({
      user: {
        id: user._id,
        clerk_id: user.clerkId,
        username: user.username,
        email: user.email,
        user_type: user.userType,
      },
    });
  } catch (error) {
    console.error("Get current user error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

// ✅ ADD LOGOUT ENDPOINT
// controllers/authController.js - FIXED LOGOUT
export const logoutUser = async (req, res) => {
  try {
    console.log("🔒 Logging out user...");
    
    // ✅ FIXED: Match the same cookie options as login
    res.clearCookie("token", {
      httpOnly: true,
      secure: false, // ✅ Must match login configuration
      sameSite: "lax", // ✅ Must match login configuration
      path: '/',
    });

    console.log("✅ Token cookie cleared");

    return res.json({ 
      message: "Logout successful",
      logoutTime: new Date().toISOString()
    });
  } catch (error) {
    console.error("Logout error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

export const issueMockInterviewLaunchToken = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { candidateId } = req.body || {};
    if (!candidateId || typeof candidateId !== "string") {
      return res.status(400).json({ error: "candidateId is required" });
    }

    const payload = {
      candidateId: candidateId.trim(),
      module1UserId: String(req.user._id),
      email: req.user.email || "",
      name: req.user.username || "",
      role: req.user.userType || "candidate",
    };

    const launchToken = jwt.sign(payload, MOCK_INTERVIEW_SHARED_SECRET, {
      expiresIn: MOCK_INTERVIEW_TOKEN_TTL,
      issuer: MOCK_INTERVIEW_TOKEN_ISSUER,
      audience: MOCK_INTERVIEW_TOKEN_AUDIENCE,
      subject: String(req.user._id),
    });

    return res.json({
      launchToken,
      expiresIn: MOCK_INTERVIEW_TOKEN_TTL,
      tokenType: "Bearer",
    });
  } catch (error) {
    console.error("Issue launch token error:", error);
    return res.status(500).json({ error: "Failed to issue launch token" });
  }
};