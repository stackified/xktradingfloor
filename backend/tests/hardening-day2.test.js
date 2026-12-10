// Day-2 hardening tests (audit 2026-12-11: INP-02, REL-15, AUTH-15 / INP-18).
// No database and no network. Run with: npm test
process.env.R2_ENDPOINT = "https://dummy.r2.cloudflarestorage.com";
process.env.R2_BUCKET_NAME = "dummy-public";
process.env.R2_PRIVATE_BUCKET_NAME = "dummy-private";
process.env.R2_ACCESS_KEY_ID = "dummy";
process.env.R2_SECRET_ACCESS_KEY = "dummy";
process.env.FRONTEND_URL = "https://xktradingfloor.com";

const test = require("node:test");
const assert = require("node:assert/strict");

// ---- INP-02: an uploaded SVG must not run as a page on the asset domain ----
test("SVG uploads are stored as a download, images are not", () => {
    const r2 = require("../helpers/r2.helper");
    assert.equal(typeof r2.objectHeadersFor, "function");
    assert.deepEqual(r2.objectHeadersFor("123-logo.svg"), {
        ContentType: "image/svg+xml",
        ContentDisposition: "attachment",
    });
    assert.deepEqual(r2.objectHeadersFor("123-LOGO.SVG"), {
        ContentType: "image/svg+xml",
        ContentDisposition: "attachment",
    });
    assert.deepEqual(r2.objectHeadersFor("123-photo.png"), { ContentType: "image/png" });
});

test("active content types are never served inline", () => {
    const r2 = require("../helpers/r2.helper");
    for (const name of ["a.html", "a.htm", "a.xhtml", "a.xml", "a.js", "a.svgz", "a"]) {
        const headers = r2.objectHeadersFor(name);
        assert.equal(headers.ContentType, "application/octet-stream", name);
        assert.equal(headers.ContentDisposition, "attachment", name);
    }
});

// ---- REL-15: CORS allow-list ------------------------------------------------
test("CORS allows the site origins and refuses other origins", () => {
    const { isAllowedOrigin } = require("../middleware/corsOrigins");
    assert.equal(isAllowedOrigin("https://xktradingfloor.com"), true);
    assert.equal(isAllowedOrigin("https://www.xktradingfloor.com"), true);
    assert.equal(isAllowedOrigin("https://stackified.github.io"), true);
    assert.equal(isAllowedOrigin(undefined), true); // no Origin header: not a browser cross-site call
    assert.equal(isAllowedOrigin("https://evil.example"), false);
    assert.equal(isAllowedOrigin("https://xktradingfloor.com.evil.example"), false);
    assert.equal(isAllowedOrigin("null"), false);
});

test("CORS allows localhost only outside production", () => {
    const { isAllowedOrigin } = require("../middleware/corsOrigins");
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    assert.equal(isAllowedOrigin("http://localhost:5173"), false);
    process.env.NODE_ENV = "development";
    assert.equal(isAllowedOrigin("http://localhost:5173"), true);
    process.env.NODE_ENV = before;
});

test("the CORS middleware sends no allow-origin header to an unknown origin", () => {
    const { corsOptions } = require("../middleware/corsOrigins");
    const cors = require("cors")(corsOptions);
    const run = (origin) => {
        const headers = {};
        const req = { method: "GET", headers: { origin } };
        const res = { setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, getHeader: (k) => headers[k.toLowerCase()] };
        cors(req, res, () => {});
        return headers;
    };
    assert.equal(run("https://evil.example")["access-control-allow-origin"], undefined);
    assert.equal(run("https://xktradingfloor.com")["access-control-allow-origin"], "https://xktradingfloor.com");
    assert.equal(run("https://xktradingfloor.com")["access-control-allow-credentials"], "true");
});

// ---- AUTH-15 / INP-18: no internal error text in production replies ---------
test("error replies hide the internal message in production", () => {
    const { sendErrorResponse } = require("../utils/response");
    const send = (env) => {
        const before = process.env.NODE_ENV;
        process.env.NODE_ENV = env;
        let body;
        const res = { status: () => res, json: (b) => { body = b; return res; } };
        const original = console.error;
        console.error = () => {};
        sendErrorResponse(res, new Error("E11000 duplicate key error collection: xk.users"));
        console.error = original;
        process.env.NODE_ENV = before;
        return body;
    };
    const prod = send("production");
    assert.equal(prod.success, false);
    assert.equal(prod.message, "An error occurred. Please contact support or try again later.");
    assert.equal(prod.actualMessage, undefined);
    assert.match(send("development").actualMessage, /E11000/);
});
