// Company review screenshots: stored in the private bucket, shown only to
// staff and the reviewer, through signed links. No database and no network.
// Run with: npm test
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "unit-test-secret";
process.env.DOMAIN = "example.test";
// Dummy values so that the service modules load. Nothing is sent.
process.env.BREVO_API_KEY = "dummy-not-a-real-key";
process.env.R2_ENDPOINT = "https://dummy.r2.cloudflarestorage.com";
process.env.R2_BUCKET_NAME = "dummy-public";
process.env.R2_PRIVATE_BUCKET_NAME = "dummy-private";
process.env.R2_PUBLIC_DOMAIN = "https://files.example.test";
process.env.R2_ACCESS_KEY_ID = "dummy";
process.env.R2_SECRET_ACCESS_KEY = "dummy";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { S3Client } = require("@aws-sdk/client-s3");

// The storage: every command is recorded, HEAD answers from `privateKeys`.
const sent = [];
const privateKeys = new Set();
let headError = null;
S3Client.prototype.send = async function send(command) {
    const name = command.constructor.name;
    sent.push({ name, ...command.input });
    if (name === "HeadObjectCommand") {
        if (headError) throw headError;
        if (!privateKeys.has(command.input.Key)) {
            throw Object.assign(new Error("NotFound"), { $metadata: { httpStatusCode: 404 } });
        }
    }
    return {};
};

const ReviewModel = require("../models/review.model");
const CompanyModel = require("../models/company.model");
const emailService = require("../services/email.service");
const { reviewScreenshotLink } = require("../helpers/reviewScreenshot");
const reviewController = require("../controllers/review.controller");
const companyController = require("../controllers/company.controller");

const AUTHOR = "64b000000000000000000001";
const OTHER = "64b000000000000000000002";
const COMPANY = "64b0000000000000000000c1";
const OLD_URL = "https://files.example.test/Reviews/1-old.png";

let stored = [];
ReviewModel.find = () => {
    const query = {
        populate: () => query,
        lean: async () => structuredClone(stored),
        then: (ok, fail) => Promise.resolve([]).then(ok, fail),
    };
    return query;
};
ReviewModel.findOne = async () => null;
let saved = null;
ReviewModel.prototype.save = async function save() {
    saved = this.screenshot;
    return this;
};
CompanyModel.findById = () => {
    const company = { _id: COMPANY, status: "approved", isActive: true, save: async () => {} };
    const query = {
        populate: () => query,
        select: () => query,
        lean: async () => ({ _id: COMPANY, status: "approved" }),
        then: (ok, fail) => Promise.resolve(company).then(ok, fail),
    };
    return query;
};
emailService.sendBrokerReviewNotification = async () => {};

async function run(handler, req) {
    const res = {
        code: 200,
        status(code) { this.code = code; return this; },
        json(body) { this.body = JSON.parse(JSON.stringify(body)); return this; },
    };
    await handler({ query: {}, params: {}, body: {}, ...req }, res);
    return res;
}

const isSigned = (link, key) => {
    const url = new URL(link);
    assert.ok(decodeURIComponent(url.pathname).endsWith(`/dummy-private/${key}`), url.pathname);
    assert.equal(url.searchParams.get("X-Amz-Expires"), "3600");
    assert.ok(url.searchParams.get("X-Amz-Signature"));
};

const imageFile = () => {
    const file = path.join(os.tmpdir(), `xk-review-${process.pid}-${Date.now()}.png`);
    fs.writeFileSync(file, "image");
    return { path: file, filename: "2-new.png" };
};

test.beforeEach(() => {
    sent.length = 0;
    privateKeys.clear();
    headError = null;
    saved = null;
    stored = [];
});

test("a new screenshot goes to the private bucket and the key is saved", async () => {
    const res = await run(reviewController.createReview, {
        user: { _id: AUTHOR, role: "User", email: "a@example.test", fullName: "A" },
        body: { companyId: COMPANY, rating: 4, title: "Good", body: "Fine", comment: "Fine" },
        files: { screenshot: [imageFile()] },
    });
    assert.equal(res.code, 201, JSON.stringify(res.body));
    const puts = sent.filter((c) => c.name === "PutObjectCommand");
    assert.deepEqual(puts.map((c) => [c.Bucket, c.Key]), [["dummy-private", "Reviews/2-new.png"]]);
    assert.equal(saved, "Reviews/2-new.png");
    isSigned(res.body.data.screenshot, "Reviews/2-new.png");
});

test("an edit stores the new screenshot privately and saves the key", async () => {
    const review = new ReviewModel({ companyId: COMPANY, userId: AUTHOR, rating: 3, screenshot: OLD_URL });
    ReviewModel.findById = async () => review;
    const user = { _id: AUTHOR, role: "User" };

    await run(reviewController.updateReview, { user, params: { reviewId: "x" }, body: { title: "T" } });
    assert.equal(saved, OLD_URL, "an edit without a file keeps the stored value");

    const res = await run(reviewController.updateReview, {
        user, params: { reviewId: "x" }, files: { screenshot: [imageFile()] },
    });
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(saved, "Reviews/2-new.png");
    assert.equal(sent.find((c) => c.name === "PutObjectCommand").Bucket, "dummy-private");
});

test("only staff and the reviewer get a screenshot link", async () => {
    stored = [{ _id: "r1", companyId: COMPANY, userId: { _id: AUTHOR, fullName: "A" }, rating: 4, screenshot: "Reviews/3.png" }];
    const see = async (user) => {
        const res = await run(companyController.getCompanyById, { user, params: { companyId: COMPANY } });
        assert.equal(res.code, 200, JSON.stringify(res.body));
        return res.body.data.reviewsDetails[0].screenshot;
    };
    isSigned(await see({ _id: AUTHOR, role: "User" }), "Reviews/3.png");
    isSigned(await see({ _id: OTHER, role: "Operator" }), "Reviews/3.png");
    assert.equal(await see({ _id: OTHER, role: "User" }), undefined);
});

test("an old public URL works before and after its file is moved", async () => {
    assert.equal(await reviewScreenshotLink(OLD_URL), OLD_URL);
    privateKeys.add("Reviews/1-old.png");
    isSigned(await reviewScreenshotLink(OLD_URL), "Reviews/1-old.png");
});

test("a storage error or an unknown URL does not break the page", async () => {
    headError = new Error("storage is down");
    assert.equal(await reviewScreenshotLink(OLD_URL), OLD_URL);
    assert.equal(await reviewScreenshotLink("https://example.test/other.png"), "https://example.test/other.png");
    assert.equal(await reviewScreenshotLink(null), null);
});
