const r2 = require("./r2.helper");

// Proof screenshots of company reviews show trading accounts and payouts.
// They are stored in the private bucket. The database keeps the storage key,
// and staff and the reviewer get a signed link that ends after one hour.
const FOLDER = "Reviews";
const LINK_SECONDS = 60 * 60;

// Uploads the screenshot of a request. Returns its key, or "" without a file.
async function uploadReviewScreenshot(req) {
    const file = req?.files?.screenshot?.[0];
    if (!file) return "";
    return r2.uploadPrivate(file.path.replaceAll("\\", "/"), file.filename, FOLDER);
}

// Reviews from before this change hold the full public URL.
function keyFromUrl(value) {
    try {
        const path = decodeURIComponent(new URL(value).pathname);
        const start = path.indexOf(`/${FOLDER}/`);
        return start < 0 ? "" : path.slice(start + 1);
    } catch (error) {
        return "";
    }
}

// The link for a stored value (a key, or an old public URL). An old file is
// read from the private bucket once it has been moved there; until then its
// old URL still works.
async function reviewScreenshotLink(stored) {
    if (!stored) return stored;
    try {
        if (stored.startsWith(`${FOLDER}/`)) return await r2.signedPrivateUrl(stored, LINK_SECONDS);
        const key = keyFromUrl(stored);
        if (key && await r2.privateObjectExists(key)) return await r2.signedPrivateUrl(key, LINK_SECONDS);
        return stored;
    } catch (error) {
        console.error("Review screenshot link failed:", error.message);
        return stored.startsWith(`${FOLDER}/`) ? null : stored;
    }
}

// Replaces the stored value with a link on plain review objects (not Mongoose
// documents: the link must never be saved). Call it after the screenshots a
// viewer may not see have been removed.
async function withScreenshotLinks(reviews) {
    await Promise.all(reviews.map(async (review) => {
        if (review.screenshot) review.screenshot = await reviewScreenshotLink(review.screenshot);
    }));
    return reviews;
}

module.exports = { uploadReviewScreenshot, reviewScreenshotLink, withScreenshotLinks };
