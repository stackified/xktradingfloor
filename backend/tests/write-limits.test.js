// Request limits on the signed-in routes that had none: sign-out, reactivate
// a user, update a blog post (staff and author) and permanent blog delete.
// No database and no network. Run with: npm test
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "unit-test-secret";
process.env.JWT_EXPIRED_IN = "1h";
process.env.DOMAIN = "example.test";
// Dummy values so that the service modules load. Nothing is sent.
process.env.BREVO_API_KEY = "dummy-not-a-real-key";
process.env.R2_ENDPOINT = "https://dummy.r2.cloudflarestorage.com";
process.env.R2_BUCKET_NAME = "dummy-public";
process.env.R2_PRIVATE_BUCKET_NAME = "dummy-private";
process.env.R2_ACCESS_KEY_ID = "dummy";
process.env.R2_SECRET_ACCESS_KEY = "dummy";

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");

const UserModel = require("../models/user.model");
const PermissionsModel = require("../models/permissions.model");

const LIMIT = 100;
const BLOG = "64b0000000000000000000aa";
const accounts = new Map();
UserModel.findById = (id) => ({ select: async () => accounts.get(String(id)) || null });
PermissionsModel.findOne = async () => null;

const tokenFor = (id, role) => {
    accounts.set(id, { _id: id, role, isActive: true, isDeleted: false, tokenVersion: 0 });
    return jwt.sign({ _id: id, role, tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
};

let server;
let base;
test.before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api", require("../routes/api/index"));
    await new Promise((resolve) => {
        server = app.listen(0, "127.0.0.1", resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());

async function send(method, path, { token, ip } = {}) {
    const res = await fetch(base + path, {
        method,
        headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(ip ? { "cf-connecting-ip": ip } : {}),
        },
        body: "{}",
    });
    await res.arrayBuffer();
    return res;
}

test("sign-out is limited per IP, before the session check", async () => {
    for (let i = 0; i < LIMIT; i += 1) {
        assert.equal((await send("POST", "/auth/logout", { ip: "203.0.113.9" })).status, 401);
    }
    const blocked = await send("POST", "/auth/logout", { ip: "203.0.113.9" });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    assert.equal((await send("POST", "/auth/logout", { ip: "203.0.113.10" })).status, 401);
});

test("staff and author writes share one limit per signed-in user", async () => {
    // An Operator passes the staff gate; the Admin-only check answers 403.
    const token = tokenFor("64b000000000000000000011", "Operator");
    for (let i = 0; i < LIMIT; i += 1) {
        assert.equal((await send("POST", "/admin/users/reactivateUser", { token })).status, 403);
    }
    for (const [method, path] of [
        ["POST", "/admin/users/reactivateUser"],
        ["PUT", `/admin/blogs/${BLOG}/updateblog`],
        ["DELETE", `/admin/blogs/${BLOG}/permanentdeleteblog`],
        ["PUT", `/blogs/${BLOG}/updateblog`],
    ]) {
        assert.equal((await send(method, path, { token })).status, 429, `${method} ${path}`);
    }

    const other = tokenFor("64b000000000000000000012", "Operator");
    assert.equal((await send("POST", "/admin/users/reactivateUser", { token: other })).status, 403);
});
