// CORS allow-list. The API sends credentials, so it must name the origins it
// trusts; "reflect any origin" lets every website call the API as the visitor.
//
// Allowed: the production site, the staging site, FRONTEND_URL, and any
// extra origin in CORS_ORIGINS (comma-separated). Localhost only outside
// production. A request with no Origin header (curl, server-to-server,
// same-origin navigation) is not a cross-site browser call and passes.
const DEFAULT_ORIGINS = [
    "https://xktradingfloor.com",
    "https://www.xktradingfloor.com",
    "https://stackified.github.io",
];

const LOCAL_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function originOf(value) {
    try {
        return new URL(String(value).trim()).origin;
    } catch (e) {
        return null;
    }
}

function allowedOrigins() {
    const fromEnv = [process.env.FRONTEND_URL, ...(process.env.CORS_ORIGINS || "").split(",")]
        .map((v) => (v && v.trim() ? originOf(v) : null))
        .filter(Boolean);
    return new Set([...DEFAULT_ORIGINS, ...fromEnv]);
}

function isAllowedOrigin(origin) {
    if (origin === undefined || origin === null || origin === "") return true;
    if (allowedOrigins().has(origin)) return true;
    if (process.env.NODE_ENV !== "production" && LOCAL_RE.test(origin)) return true;
    return false;
}

const corsOptions = {
    // false = no CORS headers: the browser then blocks the cross-site read.
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    credentials: true,
};

module.exports = { isAllowedOrigin, corsOptions, DEFAULT_ORIGINS };
