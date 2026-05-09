const express = require("express");
const { signup, signin, me, signout } = require("../controllers/authController");
const { requireLaunchAuth } = require("../middleware/auth");

const router = express.Router();

router.post("/signup", signup);
router.post("/signin", signin);
router.get("/me", requireLaunchAuth, me);
router.post("/signout", signout);

module.exports = router;

