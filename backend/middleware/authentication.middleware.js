const { sendErrorResponse } = require("../utils/response");
const { sessionFromRequest, REASONS } = require("./sessionUser");

module.exports = async (req, res, next) => {
    let session;
    try {
        session = await sessionFromRequest(req);
    } catch (error) {
        // Database problem: answer, never leave the promise rejected.
        console.error("Session check failed:", error.message);
        return sendErrorResponse(res, "Service temporarily unavailable. Please try again.", 503, true, true);
    }

    if (session.user) {
        req.user = session.user;
        return next();
    }
    if (session.reason === REASONS.invalid) {
        return sendErrorResponse(res, "Session expired or invalid token", 401, true, true);
    }
    if (session.reason === REASONS.revoked) {
        return sendErrorResponse(res, "Your session has expired. Please log in again.", 401, true, true);
    }
    return sendErrorResponse(res, "Unauthorized Access", 401, true, true);
};
