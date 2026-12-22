var express = require('express');
var router = express.Router();
const authCtrl = require("../../controllers/auth.controller");
const authentication = require("../../middleware/authentication.middleware");
const {
    forgotPasswordLimiter,
    resetPasswordLimiter,
    loginLimiter,
    logoutLimiter,
    signupLimiter,
    updatePasswordLimiter,
} = require("../../middleware/rateLimit.middleware");

router.post("/signup", signupLimiter, authCtrl.signup);
router.post("/forget-password", forgotPasswordLimiter, authCtrl.forgetpassword);
router.get("/reset-password/validate", authCtrl.validateResetToken);
router.post("/reset-password", resetPasswordLimiter, authCtrl.resetpassword);
// The caller must be signed in; the account is taken from the session.
router.post("/update-password", authentication, updatePasswordLimiter, authCtrl.updatepassword);
// reactivateUser moved to /api/admin/users/reactivateUser (Admin only).
router.post("/login", loginLimiter, authCtrl.login);
router.post("/logout", logoutLimiter, authentication, authCtrl.logout);

module.exports = router;