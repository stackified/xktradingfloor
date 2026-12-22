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
const calls = { findOne: [], findById: [], saved: [], updateOne: [] };
let nextUser = null;
let limits = new Map();
let dbDown = false;
// Accounts behind the test tokens: what the session check reads from the
// "database" (role, active, token version).
const accounts = new Map();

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
    return {
        // The session check selects the token version; handlers select other fields.
        select: (fields) => {
            if (dbDown) return Promise.reject(new Error("database is down"));
            const session = String(fields).includes("tokenVersion");
            return Promise.resolve(session ? accounts.get(String(id)) || nextUser : nextUser);
        },
        then: (ok, fail) => Promise.resolve(nextUser).then(ok, fail),
    };
};
UserModel.updateOne = async (filter, update) => {
    calls.updateOne.push({ filter, update });
    return { modifiedCount: 1 };
};
UserModel.prototype.save = async function save() {
    calls.saved.push(this);
    return this;
};
PermissionsModel.findOne = async () => null;

const inWindow = (record, filter) => {
    if (!filter.windowStart) return true;
    if (!record) return false;
    if (filter.windowStart.$gt !== undefined) return record.windowStart > filter.windowStart.$gt;
    if (filter.windowStart.$lte !== undefined) return record.windowStart <= filter.windowStart.$lte;
    return true;
};
RateLimitModel.findOne = async (filter) => {
    const record = limits.get(filter.key);
    return record && inWindow(record, filter) ? record : null;
};
// One step, as the database does it: find, change, return.
RateLimitModel.findOneAndUpdate = async (filter, update, options = {}) => {
    let record = limits.get(filter.key);
    if (filter.windowStart && !inWindow(record, filter)) {
        if (!options.upsert) return null;
        // An upsert that matches nothing inserts; the unique key refuses a
        // second record with the same key.
        if (record) throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }
    if (!record) {
        if (!options.upsert) return null;
        record = { key: filter.key, count: 0 };
        limits.set(filter.key, record);
    }
    for (const [field, by] of Object.entries(update.$inc || {})) record[field] = (record[field] || 0) + by;
    Object.assign(record, update.$set || {});
    return { ...record }; // a snapshot, as the database returns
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

// A token as the API signs it, plus the account the session check will find.
// `account` overrides what the "database" holds (a later role change, a
// disabled account, a raised token version).
const tokenFor = (id, role, account = {}) => {
    accounts.set(String(id), { _id: id, role, isActive: true, isDeleted: false, tokenVersion: 0, ...account });
    return jwt.sign({ _id: id, role, tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
};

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
    calls.updateOne = [];
    nextUser = null;
    limits = new Map();
    dbDown = false;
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
    // Both lookups (session check and handler) use the id from the token.
    assert.deepEqual([...new Set(calls.findById)], ["64b0000000000000000000aa"]);
});

// ---- AUTH-04 ---------------------------------------------------------------
test("wrong passwords for one account are rate limited", async () => {
    nextUser = fakeUser();
    let last;
    for (let i = 0; i < 11; i += 1) {
        last = await post("/auth/login", { email: "user@example.test", password: "x" });
    }
    assert.equal(last.status, 429);
});

test("correct sign-ins do not use up the wrong-password limit", async () => {
    nextUser = fakeUser();
    let last;
    for (let i = 0; i < 12; i += 1) {
        last = await post("/auth/login", { email: "user@example.test", password: "Right-Password-1" });
    }
    assert.equal(last.status, 200);
});

test("sign-in requests are limited per client", async () => {
    nextUser = fakeUser();
    let last;
    for (let i = 0; i < 31; i += 1) {
        last = await post("/auth/login", { email: `u${i}@example.test`, password: "Right-Password-1" });
    }
    assert.equal(last.status, 429);
});

test("sign-up form errors do not lock a visitor out", async () => {
    for (let i = 0; i < 6; i += 1) {
        const bad = await post("/auth/signup", { email: "", password: "Strong-Pass-1", fullName: "X" });
        assert.equal(bad.status, 400);
    }
    const ok = await post("/auth/signup", { email: "late@example.test", password: "Strong-Pass-1", fullName: "Late" });
    assert.equal(ok.status, 200);
});

test("the limit counter is not passed by requests that arrive together", async () => {
    const { hitRateLimit } = require("../middleware/rateLimit.middleware");
    await hitRateLimit("burst:test", 5, 60000); // opens the window
    const results = await Promise.all(Array.from({ length: 20 }, () => hitRateLimit("burst:test", 5, 60000)));
    assert.equal(results.filter((r) => r.allowed).length, 4);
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

// ---- day 3: sessions ---------------------------------------------------------
test("a role change takes effect at once, not when the token expires", async () => {
    // The token was signed for an Admin; the account is a User now.
    const stale = tokenFor("64b000000000000000000010", "Admin", { role: "User" });
    nextUser = fakeUser({ isDeleted: true });
    const res = await post("/admin/users/reactivateUser", { email: "user@example.test" }, stale);
    assert.equal(res.status, 403);
    assert.equal(calls.saved.length, 0);
});

test("a token without a token version is refused", async () => {
    accounts.set("64b000000000000000000011", { role: "Admin", isActive: true, isDeleted: false, tokenVersion: 0 });
    const old = jwt.sign({ _id: "64b000000000000000000011", role: "Admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const res = await post("/admin/users/reactivateUser", { email: "user@example.test" }, old);
    assert.equal(res.status, 401);
});

test("a token of a disabled or signed-out account is refused", async () => {
    const disabled = tokenFor("64b000000000000000000012", "Admin", { isActive: false });
    assert.equal((await post("/admin/users/reactivateUser", { email: "a@example.test" }, disabled)).status, 401);
    const signedOut = tokenFor("64b000000000000000000013", "Admin", { tokenVersion: 1 });
    assert.equal((await post("/admin/users/reactivateUser", { email: "a@example.test" }, signedOut)).status, 401);
});

test("a token signed with another algorithm is refused", async () => {
    tokenFor("64b000000000000000000014", "Admin");
    const none = [
        Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url"),
        Buffer.from(JSON.stringify({ _id: "64b000000000000000000014", role: "Admin", tv: 0 })).toString("base64url"),
        "",
    ].join(".");
    assert.equal((await post("/admin/users/reactivateUser", { email: "a@example.test" }, none)).status, 401);
});

test("a database error in the session check gives 503 and the server stays up", async () => {
    const token = tokenFor("64b000000000000000000015", "Admin");
    dbDown = true;
    const res = await post("/admin/users/reactivateUser", { email: "a@example.test" }, token);
    assert.equal(res.status, 503);
    dbDown = false;
    nextUser = fakeUser({ isDeleted: true });
    assert.equal((await post("/admin/users/reactivateUser", { email: "user@example.test" }, token)).status, 200);
});

test("sign-out needs a session and ends every session of the account", async () => {
    assert.equal((await post("/auth/logout", {})).status, 401);
    const token = tokenFor("64b000000000000000000016", "User");
    const res = await post("/auth/logout", {}, token);
    assert.equal(res.status, 200);
    assert.equal(calls.updateOne.length, 1);
    assert.equal(String(calls.updateOne[0].filter._id), "64b000000000000000000016");
    assert.deepEqual(calls.updateOne[0].update, { $inc: { tokenVersion: 1 } });
});

// ---- day 3: replies and password change --------------------------------------
test("the login reply holds no password hash and no reset fields", async () => {
    nextUser = fakeUser({ resetPasswordToken: "hash-of-token", resetPasswordExpiry: new Date(), tokenVersion: 3 });
    const res = await post("/auth/login", { email: "user@example.test", password: "Right-Password-1" });
    assert.equal(res.status, 200);
    for (const field of ["password", "resetPasswordToken", "resetPasswordExpiry", "tokenVersion"]) {
        assert.equal(field in res.json.data, false, field);
    }
    assert.equal(res.json.data.email, "user@example.test");
});

test("the add-staff reply holds no password hash", async () => {
    const admin = tokenFor("64b000000000000000000017", "Admin");
    const res = await post(
        "/admin/users/addAdminUser",
        { email: "staff@example.test", password: "Strong-Pass-1", fullName: "Staff", mobileNumber: "1", role: "Operator" },
        admin
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.data.role, "Operator");
    assert.equal("password" in res.json.data, false);
});

test("update-password answers 400 for bad input and clears an open reset link", async () => {
    const token = tokenFor("64b000000000000000000018", "User");
    nextUser = fakeUser({ resetPasswordToken: "hash-of-token", resetPasswordExpiry: new Date(Date.now() + 60000) });
    const mismatch = await post(
        "/auth/update-password",
        { currentPassword: "Right-Password-1", newPassword: "New-Strong-Pass-1", confirmPassword: "other" },
        token
    );
    assert.equal(mismatch.status, 400);
    const wrong = await post(
        "/auth/update-password",
        { currentPassword: { $ne: "" }, newPassword: "New-Strong-Pass-1", confirmPassword: "New-Strong-Pass-1" },
        token
    );
    assert.equal(wrong.status, 400);
    assert.equal(calls.saved.length, 0);

    const ok = await post(
        "/auth/update-password",
        { currentPassword: "Right-Password-1", newPassword: "New-Strong-Pass-1", confirmPassword: "New-Strong-Pass-1" },
        token
    );
    assert.equal(ok.status, 200);
    assert.equal(calls.saved.length, 1);
    assert.equal(calls.saved[0].resetPasswordToken, null);
    assert.equal(calls.saved[0].resetPasswordExpiry, null);
    assert.equal(calls.saved[0].tokenVersion, 1);
});

// ---- review of day 3 --------------------------------------------------------
test("requests that arrive when a window has ended share one new window", async () => {
    const { hitRateLimit } = require("../middleware/rateLimit.middleware");
    limits.set("ended:test", { key: "ended:test", count: 9, windowStart: new Date(Date.now() - 120000) });
    const results = await Promise.all(Array.from({ length: 20 }, () => hitRateLimit("ended:test", 5, 60000)));
    assert.equal(results.filter((r) => r.allowed).length, 5);
    assert.equal(limits.get("ended:test").count, 20);
});

test("wrong passwords from one address do not lock the owner out on another address", async () => {
    const from = (ip, password) =>
        fetch(base + "/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json", "cf-connecting-ip": ip },
            body: JSON.stringify({ email: "user@example.test", password }),
        });
    nextUser = fakeUser();
    for (let i = 0; i < 10; i++) assert.equal((await from("203.0.113.5", "wrong")).status, 401);
    assert.equal((await from("203.0.113.5", "Right-Password-1")).status, 429);
    assert.equal((await from("198.51.100.7", "Right-Password-1")).status, 200);
});
