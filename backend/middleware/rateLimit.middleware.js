const { rateLimit: expressRateLimit, ipKeyGenerator } = require("express-rate-limit");
const { sendErrorResponse } = require("../utils/response");
const RateLimitModel = require("../models/RateLimit.model");

// The visitor's IP for rate limits. Render sits behind Cloudflare, which sets
// CF-Connecting-IP itself and overwrites any value a client sends. The first
// X-Forwarded-For entry is client-controlled, so it is never used; without
// Cloudflare the last entry (added by the nearest proxy) is.
function getClientIp(req) {
    const cf = req.headers["cf-connecting-ip"] || req.headers["true-client-ip"];
    if (cf) return String(cf).trim();
    const forwarded = req.headers["x-forwarded-for"];
    if (forwarded) {
        const hops = String(forwarded).split(",").map((s) => s.trim()).filter(Boolean);
        if (hops.length) return hops[hops.length - 1];
    }
    return req.clientIp || req.ip || "unknown";
}

// Counts one attempt and says if it is still inside the limit.
//
// The count is raised with one atomic $inc, so requests that arrive at the
// same time cannot all read the old count and pass. The window is fixed: it
// starts with the first attempt and ends windowMs later.
async function hitRateLimit(key, maxAttempts, windowMs) {
    const now = Date.now();
    const inWindow = await RateLimitModel.findOneAndUpdate(
        { key, windowStart: { $gt: new Date(now - windowMs) } },
        { $inc: { count: 1 } },
        { new: true }
    );
    if (inWindow) {
        const retryAfterMs = Math.max(0, new Date(inWindow.windowStart).getTime() + windowMs - now);
        return { allowed: inWindow.count <= maxAttempts, retryAfterMs };
    }

    // No record, or the old window is over: start a new window. The filter
    // matches an ended window only. When another request has just started
    // the new window, nothing matches, the insert hits the unique key, and
    // this request counts on that window.
    try {
        await RateLimitModel.findOneAndUpdate(
            { key, windowStart: { $lte: new Date(now - windowMs) } },
            { $set: { key, count: 1, windowStart: new Date(now), expiresAt: new Date(now + windowMs) } },
            { upsert: true, new: true }
        );
    } catch (error) {
        // Two attempts at the same moment: the unique key lets one win.
        // The other one counts on the winner's record.
        if (error && error.code === 11000) return hitRateLimit(key, maxAttempts, windowMs);
        throw error;
    }
    return { allowed: true, retryAfterMs: 0 };
}

// Reads the limit without counting an attempt.
async function peekRateLimit(key, maxAttempts, windowMs) {
    const now = Date.now();
    const record = await RateLimitModel.findOne({ key, windowStart: { $gt: new Date(now - windowMs) } });
    if (!record || record.count < maxAttempts) return { allowed: true, retryAfterMs: 0 };
    return {
        allowed: false,
        retryAfterMs: Math.max(0, new Date(record.windowStart).getTime() + windowMs - now),
    };
}

function rateLimit(keyPrefix, maxAttempts, windowMs, getKey) {
    return async (req, res, next) => {
        let result;
        try {
            result = await hitRateLimit(
                `${keyPrefix}:${getKey(req)}`,
                maxAttempts,
                windowMs
            );
        } catch (error) {
            // A database error here must not crash the process (an async
            // middleware rejection is unhandled in Express 4). Let the
            // request go on; the handler fails by itself if the database is down.
            console.error("Rate limit check failed:", error.message);
            return next();
        }

        if (!result.allowed) {
            res.setHeader("Retry-After", String(Math.ceil(result.retryAfterMs / 1000)));
            return sendErrorResponse(
                res,
                "Too many attempts. Please wait and try again later.",
                429,
                true,
                true
            );
        }

        next();
    };
}

const tooMany = (req, res) =>
    sendErrorResponse(res, "Too many attempts. Please wait and try again later.", 429, true, true);

// Blog edits and staff account actions: 100 per signed-in user per 15 minutes,
// counted together. Mount it after authentication and before any other work.
// The count is in memory (one server instance) and restarts with the server.
const signedInWriteLimiter = expressRateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user?._id || ipKeyGenerator(getClientIp(req))),
    handler: tooMany,
});

// Sign-out: 100 per IP per 15 minutes (an office shares one IP). It runs
// before authentication, which reads the database.
const logoutLimiter = expressRateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(getClientIp(req)),
    handler: tooMany,
});

module.exports = {
    signedInWriteLimiter,
    logoutLimiter,
    getClientIp,
    rateLimit,
    hitRateLimit,
    peekRateLimit,
    // Public forms: 5 per IP per 10 minutes (B16 event sign-up, B20 contact).
    eventRegistrationLimiter: rateLimit(
        "event-register-ip",
        5,
        10 * 60 * 1000,
        getClientIp
    ),
    contactLimiter: rateLimit(
        "contact-ip",
        5,
        10 * 60 * 1000,
        getClientIp
    ),
    // Blog comments: per signed-in user, 6 per 10 minutes.
    commentLimiter: rateLimit(
        "blog-comment",
        6,
        10 * 60 * 1000,
        (req) => String(req.user?._id || getClientIp(req))
    ),
    forgotPasswordLimiter: rateLimit(
        "forgot-ip",
        10,
        60 * 60 * 1000,
        getClientIp
    ),
    // Sign-in: 30 requests per IP per 15 minutes (an office shares one IP).
    // Wrong passwords have a second, stricter limit per e-mail address in
    // the login handler.
    loginLimiter: rateLimit(
        "login-ip",
        30,
        15 * 60 * 1000,
        getClientIp
    ),
    // Sign-up: 30 requests per IP per hour. Created accounts have a second
    // limit (5 per hour) in the sign-up handler, so form errors do not lock
    // a visitor out.
    signupLimiter: rateLimit(
        "signup-attempt-ip",
        30,
        60 * 60 * 1000,
        getClientIp
    ),
    // Change password: 5 tries per signed-in user per 15 minutes.
    updatePasswordLimiter: rateLimit(
        "update-password",
        5,
        15 * 60 * 1000,
        (req) => String(req.user?._id || getClientIp(req))
    ),
    resetPasswordLimiter: rateLimit(
        "reset-ip",
        8,
        15 * 60 * 1000,
        getClientIp
    ),
};
