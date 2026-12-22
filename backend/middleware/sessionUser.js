const jwt = require("jsonwebtoken");
const UserModel = require("../models/user.model");
const environment = require("../utils/environment");

// One place that turns a request's token into the signed-in user.
//
// The token only says who the caller is. Everything that can change while a
// token is alive is read from the database on each request: the role, whether
// the account is active, and the token version (raised by a password change,
// a password reset and a sign-out). So a demoted, disabled or signed-out user
// loses access at once and not when the token expires.
//
// Returns { user } or { reason }. A database error is thrown to the caller.
const REASONS = {
    missing: "missing",
    invalid: "invalid",
    inactive: "inactive",
    revoked: "revoked",
};

function readToken(req) {
    const authHeader = req.headers.authorization || "";
    return (authHeader && authHeader.split(" ")[1]) || (req.cookies && req.cookies.token) || "";
}

async function sessionFromRequest(req) {
    const token = readToken(req);
    if (!token) return { reason: REASONS.missing };

    let claims;
    try {
        claims = jwt.verify(token, environment.jwt.secret, { algorithms: ["HS256"] });
    } catch (error) {
        return { reason: REASONS.invalid };
    }
    // Every token this API signs carries the token version. One without it
    // cannot be checked against the account, so it is not accepted.
    if (!claims || typeof claims !== "object" || !claims._id || typeof claims.tv !== "number") {
        return { reason: REASONS.invalid };
    }

    const user = await UserModel.findById(claims._id).select("tokenVersion isActive isDeleted role");
    if (!user || user.isDeleted || !user.isActive) return { reason: REASONS.inactive };
    if ((user.tokenVersion || 0) !== claims.tv) return { reason: REASONS.revoked };

    return { user: { ...claims, role: user.role } };
}

module.exports = { sessionFromRequest, REASONS };
