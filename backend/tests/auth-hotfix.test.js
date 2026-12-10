// Security hotfix tests (audit 2026-12-11: AUTH-01..05, AUTH-09).
// No database and no network: the models and the mail service are replaced
// by in-memory stubs. Run with: npm test
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "unit-test-secret";
process.env.JWT_EXPIRED_IN = "1h";
process.env.DOMAIN = "example.test";
process.env.MASTER_PASSWORD = "Master-Test-Value-1";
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
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");

const UserModel = require("../models/user.model");
const PermissionsModel = require("../models/permissions.model");
const RateLimitModel = require("../models/RateLimit.model");
const emailService = require("../services/email.service");

// ---- stubs -----------------------------------------------------------------
const calls = { findOne: [], findById: [], saved: [] };
let nextUser = null;
let limits = new Map();

const query = (value) => ({
    select: () => Promise.resolve(value),
    then: (ok, fail) => Promise.resolve(value).then(ok, fail),
});

UserModel.findOne = (filter) => {
    calls.findOne.push(filter);
    return query(nextUser);
};
UserModel.findById = (id) => {
    calls.findById.push(String(id));
    return query(nextUser);
};
UserModel.prototype.save = async function save() {
    calls.saved.push(this);
    return this;
};
PermissionsModel.findOne = async () => null;

RateLimitModel.findOne = async ({ key }) => limits.get(key) || null;
RateLimitModel.findOneAndUpdate = async ({ key }, doc) => {
    const record = { ...doc, save: async () => record };
    limits.set(key, record);
    return record;
};

for (const name of ["sendWelcomeEmail", "sendLoginNotification", "sendSecurityAlert"]) {
    emailService[name] = async () => {};
}

function fakeUser(overrides = {}) {
    const user = {
        _id: "64b000000000000000000001",
        email: "user@example.test",
        role: "User",
        isDeleted: false,
        isActive: true,
        tokenVersion: 0,
        password: "stored-hash",
        comparePassword(plain, cb) {
            cb(null, plain === "Right-Password-1");
        },
        toJSON() {
            const { comparePassword, toJSON, save, ...plain } = this;
            return plain;
        },
        async save() {
            calls.saved.push(this);
            return this;
        },
        ...overrides,
    };
    return user;
}

const tokenFor = (id, role) =>
    jwt.sign({ _id: id, role }, process.env.JWT_SECRET, { expiresIn: "1h" });

// ---- app -------------------------------------------------------------------
let server;
let base;

test.before(async () => {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    try {
        app.use(require("../middleware/stripOperators.middleware"));
    } catch (e) {
        // Old code: the guard does not exist. The tests below then fail.
    }
    app.use("/api", require("../routes/api/index"));
    await new Promise((resolve) => {
        server = app.listen(0, "127.0.0.1", resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api`;
});

test.after(() => server.close());

test.beforeEach(() => {
    calls.findOne = [];
    calls.findById = [];
    calls.saved = [];
    nextUser = null;
    limits = new Map();
});

async function post(path, body, token) {
    const res = await fetch(base + path, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
    });
    let json = null;
    try {
        json = await res.json();
    } catch (e) {
        /* no body */
    }
    return { status: res.status, json };
}

// ---- AUTH-01 ---------------------------------------------------------------
test("sign-up ignores a role in the request body", async () => {
    const res = await post("/auth/signup", {
        email: "new@example.test",
        password: "Strong-Pass-1",
        fullName: "New User",
        role: "Admin",
    });
    assert.equal(res.status, 200);
    assert.equal(calls.saved.length, 1);
    assert.equal(calls.saved[0].role, "User");
});

test("sign-up reply does not contain the password hash", async () => {
    const res = await post("/auth/signup", {
        email: "new2@example.test",
        password: "Strong-Pass-1",
        fullName: "New User",
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.data.password, undefined);
});

// ---- AUTH-02 ---------------------------------------------------------------
test("the public reactivate route is gone", async () => {
    nextUser = fakeUser({ isDeleted: true });
    const res = await post("/auth/reactivateUser", { email: "user@example.test" });
    assert.notEqual(res.status, 200);
    assert.equal(calls.saved.length, 0);
});

test("reactivate needs an Admin session", async () => {
    nextUser = fakeUser({ isDeleted: true });
    const asUser = await post(
        "/admin/users/reactivateUser",
        { email: "user@example.test" },
        tokenFor("64b000000000000000000002", "User")
    );
    assert.equal(asUser.status, 403);
    const asOperator = await post(
        "/admin/users/reactivateUser",
        { email: "user@example.test" },
        tokenFor("64b000000000000000000003", "Operator")
    );
    assert.equal(asOperator.status, 403);
    assert.equal(calls.saved.length, 0);
});

test("an Admin can reactivate; the reply holds no user record", async () => {
    nextUser = fakeUser({ isDeleted: true });
    const res = await post(
        "/admin/users/reactivateUser",
        { email: "user@example.test" },
        tokenFor("64b000000000000000000009", "Admin")
    );
    assert.equal(res.status, 200);
    assert.equal(nextUser.isDeleted, false);
    assert.equal(res.json.data, undefined);
});

test("reactivate rejects a query object as email", async () => {
    nextUser = fakeUser({ isDeleted: true });
    const res = await post(
        "/admin/users/reactivateUser",
        { email: { $regex: "^a" } },
        tokenFor("64b000000000000000000009", "Admin")
    );
    assert.equal(res.status, 400);
    assert.equal(calls.findOne.length, 0);
});

// ---- AUTH-03 ---------------------------------------------------------------
test("login rejects a query object as email", async () => {
    nextUser = fakeUser();
    const res = await post("/auth/login", { email: { $ne: null }, password: "x" });
    assert.equal(res.status, 400);
    assert.equal(calls.findOne.length, 0);
});

test("login gives the same reply for an unknown user and a wrong password", async () => {
    nextUser = null;
    const unknown = await post("/auth/login", { email: "nobody@example.test", password: "x" });
    nextUser = fakeUser();
    const wrong = await post("/auth/login", { email: "user@example.test", password: "x" });
    assert.equal(unknown.status, wrong.status);
    assert.equal(unknown.json.message, wrong.json.message);
});

test("login does not reveal a deleted account to a wrong password", async () => {
    nextUser = fakeUser({ isDeleted: true });
    const res = await post("/auth/login", { email: "user@example.test", password: "x" });
    assert.equal(res.status, 401);
    assert.equal(res.json.message, "Invalid email or password");
});

test("login with the right password still works and tells a deleted account", async () => {
    nextUser = fakeUser();
    const ok = await post("/auth/login", { email: "user@example.test", password: "Right-Password-1" });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.token);
    assert.equal(ok.json.data.password, undefined);

    nextUser = fakeUser({ isDeleted: true });
    const deleted = await post("/auth/login", { email: "user@example.test", password: "Right-Password-1" });
    assert.equal(deleted.status, 403);
});

// ---- AUTH-09 ---------------------------------------------------------------
test("the master password does not sign in", async () => {
    nextUser = fakeUser();
    const res = await post("/auth/login", {
        email: "user@example.test",
        password: process.env.MASTER_PASSWORD,
    });
    assert.equal(res.status, 401);
});

// ---- AUTH-05 ---------------------------------------------------------------
test("update-password needs a session", async () => {
    nextUser = fakeUser();
    const res = await post("/auth/update-password", {
        userId: nextUser._id,
        currentPassword: "Right-Password-1",
        newPassword: "Another-Pass-2",
        confirmPassword: "Another-Pass-2",
    });
    assert.equal(res.status, 401);
    assert.equal(calls.findById.length, 0);
});

test("update-password uses the id from the session, not from the body", async () => {
    nextUser = fakeUser({ _id: "64b0000000000000000000aa" });
    const res = await post(
        "/auth/update-password",
        {
            userId: "64b0000000000000000000bb",
            currentPassword: "Right-Password-1",
            newPassword: "Another-Pass-2",
            confirmPassword: "Another-Pass-2",
        },
        tokenFor("64b0000000000000000000aa", "User")
    );
    assert.equal(res.status, 200);
    assert.deepEqual(calls.findById, ["64b0000000000000000000aa"]);
});

// ---- AUTH-04 ---------------------------------------------------------------
test("login is rate limited per client", async () => {
    nextUser = fakeUser();
    let last;
    for (let i = 0; i < 11; i += 1) {
        last = await post("/auth/login", { email: "user@example.test", password: "x" });
    }
    assert.equal(last.status, 429);
});

test("sign-up is rate limited per client", async () => {
    let last;
    for (let i = 0; i < 6; i += 1) {
        last = await post("/auth/signup", {
            email: `bulk${i}@example.test`,
            password: "Strong-Pass-1",
            fullName: "Bulk",
        });
    }
    assert.equal(last.status, 429);
});

// ---- guard -----------------------------------------------------------------
test("the guard removes operator keys from body and query", () => {
    const guard = require("../middleware/stripOperators.middleware");
    const req = {
        body: { name: "ok", $where: "1", nested: { $gt: 1, keep: [{ $ne: 2, v: 3 }] } },
        query: { q: "x", filter: { $regex: "a" } },
        params: {},
    };
    guard(req, {}, () => {});
    assert.deepEqual(req.body, { name: "ok", nested: { keep: [{ v: 3 }] } });
    assert.deepEqual(req.query, { q: "x", filter: {} });
});
