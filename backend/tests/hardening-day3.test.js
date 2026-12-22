// Day-3 hardening tests (security review of 22 Dec 2026).
// No database and no network. Run with: npm test
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "unit-test-secret";
process.env.BREVO_API_KEY = "dummy-not-a-real-key";
process.env.R2_ENDPOINT = "https://dummy.r2.cloudflarestorage.com";
process.env.R2_BUCKET_NAME = "dummy-public";
process.env.R2_PRIVATE_BUCKET_NAME = "dummy-private";
process.env.R2_ACCESS_KEY_ID = "dummy";
process.env.R2_SECRET_ACCESS_KEY = "dummy";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const withEnv = (name, value, fn) => {
    const before = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    try {
        return fn();
    } finally {
        if (before === undefined) delete process.env[name];
        else process.env[name] = before;
    }
};

// ---- page size -----------------------------------------------------------------
test("page size has an upper limit and no 'return everything' value", () => {
    const { getPagination, MAX_PAGE_SIZE } = require("../utils/fn");
    assert.deepEqual(getPagination(1, 20), { limit: 20, offset: 0 });
    assert.deepEqual(getPagination(3, 20), { limit: 20, offset: 40 });
    assert.deepEqual(getPagination(undefined, undefined), { limit: 10, offset: 0 });
    assert.equal(getPagination(1, 0).limit, 10);
    assert.equal(getPagination(1, -5).limit, 10);
    assert.equal(getPagination(1, "abc").limit, 10);
    assert.equal(getPagination(1, 1e9).limit, MAX_PAGE_SIZE);
    assert.equal(getPagination(-4, 10).offset, 0);
});

// ---- operator guard ---------------------------------------------------------------
test("the guard empties input that is nested too deep", () => {
    const { strip } = require("../middleware/stripOperators.middleware");
    let deep = { $where: "1", ok: true };
    for (let i = 0; i < 40; i += 1) deep = { level: deep };
    strip(deep);
    assert.equal(JSON.stringify(deep).includes("$where"), false);
    assert.equal(JSON.stringify(deep).includes("ok"), false);
});

test("multipart fields pass the guard after the upload parser ran", async () => {
    const express = require("express");
    const upload = require("../middleware/file-upload.middleware");
    const app = express();
    app.post("/t", upload.fileUpload("guard-test", ["image"], [{ name: "image", maxCount: 1 }]), (req, res) => res.json(req.body));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
        const form = new FormData();
        form.append("email[$ne]", "x");
        form.append("name", "kept");
        const res = await fetch(`http://127.0.0.1:${server.address().port}/t`, { method: "POST", body: form });
        const body = await res.json();
        assert.equal(JSON.stringify(body).includes("$ne"), false);
        assert.equal(body.name, "kept");
    } finally {
        server.close();
    }
});

// ---- uploads ---------------------------------------------------------------------------
test("upload temp files are kept outside the served public folder", () => {
    const { UPLOAD_TMP_ROOT } = require("../middleware/file-upload.middleware");
    const publicDir = path.resolve(__dirname, "..", "public");
    const relative = path.relative(publicDir, path.resolve(UPLOAD_TMP_ROOT));
    assert.equal(relative.startsWith("..") || path.isAbsolute(relative), true);
});

// ---- error text ---------------------------------------------------------------------------
test("internal error text is hidden when NODE_ENV is not set", () => {
    const { sendErrorResponse } = require("../utils/response");
    const send = () => {
        let body;
        const res = { status: () => res, json: (b) => { body = b; return res; } };
        const original = console.error;
        console.error = () => {};
        try {
            sendErrorResponse(res, new Error("connect ECONNREFUSED 10.0.0.5:27017"));
        } finally {
            console.error = original;
        }
        return body;
    };
    assert.equal(withEnv("NODE_ENV", undefined, send).actualMessage, undefined);
    assert.equal(withEnv("NODE_ENV", "staging", send).actualMessage, undefined);
    assert.match(withEnv("NODE_ENV", "development", send).actualMessage, /ECONNREFUSED/);
});

test("the access log does not hold the reset token", () => {
    const safeLogUrl = require("../utils/safeLogUrl");
    const token = "a".repeat(64);
    assert.equal(safeLogUrl(`/api/auth/reset-password/validate?token=${token}`), "/api/auth/reset-password/validate?token=[redacted]");
    assert.equal(safeLogUrl(`/x?page=2&token=${token}&size=5`), "/x?page=2&token=[redacted]&size=5");
    assert.equal(safeLogUrl("/api/blogs?page=2"), "/api/blogs?page=2");
});

// ---- private documents -------------------------------------------------------------------
test("a private upload has no public-bucket fallback in production", () => {
    const r2 = require("../helpers/r2.helper");
    const environment = require("../utils/environment");
    assert.equal(r2.privateBucketForUpload(), "dummy-private");
    const before = environment.r2.privateBucketName;
    environment.r2.privateBucketName = "";
    try {
        assert.throws(() => withEnv("NODE_ENV", "production", () => r2.privateBucketForUpload()), /Private storage is not configured/);
        assert.equal(withEnv("NODE_ENV", "development", () => r2.privateBucketForUpload()), "dummy-public");
    } finally {
        environment.r2.privateBucketName = before;
    }
});

// ---- replies ---------------------------------------------------------------------------------
test("publicUser removes every private account field", () => {
    const { publicUser, PRIVATE_USER_SELECT } = require("../utils/publicUser");
    const out = publicUser({
        _id: "1", email: "a@example.test", password: "hash", resetPasswordToken: "t",
        resetPasswordExpiry: new Date(), lastPasswordResetRequestedAt: new Date(), tokenVersion: 4,
    });
    assert.deepEqual(out, { _id: "1", email: "a@example.test" });
    assert.match(PRIVATE_USER_SELECT, /-password/);
    assert.match(PRIVATE_USER_SELECT, /-resetPasswordToken/);
});

// ---- company data --------------------------------------------------------------------------------
test("a licence tier from a non-Admin is not trusted", () => {
    const { lockLicenceTiers, REQUEST_BLOCKED_FIELDS } = require("../utils/companyData");
    const existing = [{ regulator: "FCA", country: "UK", licenceNumber: "123", tier: "strong" }];
    const sent = [
        { regulator: "fca ", country: "uk", licenceNumber: "123", tier: "weak" },   // known licence: tier kept
        { regulator: "FSA", country: "SC", licenceNumber: "9", tier: "strong" },    // new licence: unverified
    ];
    assert.deepEqual(lockLicenceTiers(sent, existing).map((l) => l.tier), ["strong", "unverified"]);
    assert.deepEqual(lockLicenceTiers(sent, undefined).map((l) => l.tier), ["unverified", "unverified"]);
    for (const field of ["_id", "adminId", "status", "trustScore", "scoreInputs", "trusted", "createdAt"]) {
        assert.equal(REQUEST_BLOCKED_FIELDS.includes(field), true, field);
    }
});

// ---- blog -----------------------------------------------------------------------------------------
test("an author's change to a published post goes back to review", () => {
    const { authorEditNeedsReview } = require("../controllers/blog.controller");
    assert.equal(authorEditNeedsReview("published", { title: "new" }), true);
    assert.equal(authorEditNeedsReview("published", { status: "draft" }), false);
    assert.equal(authorEditNeedsReview("published", {}), false);
    assert.equal(authorEditNeedsReview("draft", { title: "new" }), false);
});

test("a view is counted with one capped, atomic update", async () => {
    const BlogModel = require("../models/blog.model");
    const { countView } = require("../controllers/blog.controller");
    const calls = [];
    const original = BlogModel.updateOne;
    BlogModel.updateOne = async (filter, update) => {
        calls.push({ filter, update });
        return { modifiedCount: calls.length === 1 ? 1 : 0 };
    };
    try {
        const blog = { _id: "b1", views: 7 };
        await countView(blog, "anon_abc");
        assert.equal(blog.views, 8);
        await countView(blog, "anon_abc"); // same viewer again: the filter does not match
        assert.equal(blog.views, 8);
        const { filter, update } = calls[0];
        assert.deepEqual(filter, { _id: "b1", "viewedBy.identifier": { $ne: "anon_abc" } });
        assert.deepEqual(update.$inc, { views: 1 });
        assert.equal(update.$push.viewedBy.$slice < 0 && update.$push.viewedBy.$slice >= -1000, true);
        BlogModel.updateOne = async () => { throw new Error("db down"); };
        const quiet = console.error;
        console.error = () => {};
        await countView(blog, "anon_def"); // must not throw
        console.error = quiet;
    } finally {
        BlogModel.updateOne = original;
    }
});

// ---- models ---------------------------------------------------------------------------------------
test("a new password is hashed by the save hook", async () => {
    const mongoose = require("mongoose");
    const bcrypt = require("bcrypt");
    const UserModel = require("../models/user.model");
    mongoose.set("bufferCommands", false);
    const user = new UserModel({ email: "hook@example.test", password: "Plain-Text-1", fullName: "Hook" });
    // There is no database: the save fails after the hooks ran.
    await assert.rejects(user.save());
    assert.notEqual(user.password, "Plain-Text-1");
    assert.equal(await bcrypt.compare("Plain-Text-1", user.password), true);
});

// ---- server sanitizer (also proves that the HTML parser loads on this Node) ---
test("the server sanitizer removes script and handlers and keeps the content", () => {
    const { sanitizeHtml } = require("../utils/sanitizeHtml");
    const out = sanitizeHtml(
        '<h2>T</h2><p onclick="x()">a <b>b</b><script>alert(1)</script><img src=x onerror=1>' +
        '<a href="javascript:1">l</a><iframe src="https://evil.example"></iframe></p><table><tr><td>c</td></tr></table>'
    );
    assert.equal(/<script|onclick|onerror|javascript:|<iframe/i.test(out), false);
    assert.match(out, /<h2>T<\/h2>/);
    assert.match(out, /<td>c<\/td>/);
    assert.equal(sanitizeHtml("<p>plain <strong>text</strong></p>"), "<p>plain <strong>text</strong></p>");
});

// ---- staff list script: read-only by construction ---------------------------------
test("the staff list script calls no write method", () => {
    const source = require("node:fs").readFileSync(path.join(__dirname, "..", "scripts", "list-staff-accounts.js"), "utf8");
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const write of ["save(", "updateOne", "updateMany", "findOneAndUpdate", "findByIdAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete", "insertMany", "create(", "bulkWrite", "replaceOne", "$out", "$merge"]) {
        assert.equal(code.includes(write), false, write);
    }
});

// ---- dotted field names -------------------------------------------------------------
test("dotted field names are removed before a company is built", () => {
    const { dropDottedKeys } = require("../utils/companyData");
    const body = dropDottedKeys({
        name: "Acme",
        "scoreInputs.payouts": 5,
        "licences.0.tier": "tier1",
        licences: [{ regulator: "X", "tier.value": "tier1" }],
        nested: { ok: 1, "a.b": 2 },
    });
    assert.deepEqual(body, { name: "Acme", licences: [{ regulator: "X" }], nested: { ok: 1 } });
});
