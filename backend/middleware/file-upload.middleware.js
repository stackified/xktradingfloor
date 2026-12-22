const multer = require("multer");
const fs = require("fs");
const path = require("path");
const nodePath = path;
const dayjs = require("dayjs");
const crypto = require("crypto");
const os = require("os");
const { strip } = require("./stripOperators.middleware");

// Uploads wait here until they are sent to R2. The folder is outside the
// served "public" folder: a file that is left behind (an early return, a
// failed upload) must never be downloadable from the API host.
const UPLOAD_TMP_ROOT = path.join(os.tmpdir(), "xk-uploads");
exports.UPLOAD_TMP_ROOT = UPLOAD_TMP_ROOT;

const mimeTypes = (mediaType) => {
    switch (mediaType) {
        case "image":
            return [
                "image/bmp",
                "image/gif",
                "image/ief",
                "image/jpeg",
                "image/pipeg",
                "image/tiff",
                "image/svg+xml",
                "image/png",
                "image/ico",
            ];
        case "audio":
            return [
                "audio/basic",
                "audio/mid",
                "audio/mpeg",
                "audio/mp3",
                "audio/x-mpegurl",
                "audio/x-pn-realaudio",
                "audio/x-wav",
                "audio/x-pn-realaudio",
                "audio/x-aiff",
            ];
        case "video":
            return [
                "video/mpeg",
                "video/mp4",
                "video/quicktime",
                "video/x-la-asf",
                "video/x-ms-asf",
                "video/x-msvideo",
                "video/x-sgi-movie",
            ];
        case "pdf":
            return ["application/pdf"];
        case "csv":
            return ["application/vnd.ms-excel", "text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];
        case "text":
            return ["text/plain"];
        case "excel":
            return [
                "application/vnd.ms-excel", // XLS
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // XLSX
            ];
        case "word":
            return [
                "application/msword", // DOC
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // DOCX
            ];
        case "eml":
            return [
                "message/rfc822",
                "application/vnd.ms-outlook",
                "text/plain"
            ];

        default:
            return [];
    }
};

const dest = (path) => {
    return multer.diskStorage({
        destination: (req, file, cb) => {
            const dir = nodePath.join(UPLOAD_TMP_ROOT, String(path).replace(/[^a-zA-Z0-9_-]/g, "_"), dayjs().format("YYYY-MM"));
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            cb(null, dir);
        },
        filename: (req, file, cb) => {
            const timestamp = Date.now();
            const randomStr = crypto.randomBytes(16).toString("hex");
            // Keep letters, digits, dot, dash and underscore: the name becomes
            // part of a file path here and of the storage key later.
            const safeName = nodePath.basename(String(file.originalname || "file")).replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120);
            cb(null, `${timestamp}-${randomStr}-${safeName}`);
        },
    });
};

const fileFilter = (mimeTypeArray) => {
    const allowedMimes = mimeTypeArray.map((m) => mimeTypes(m));
    return (req, file, cb) => {
        if ([].concat.apply([], allowedMimes).includes(file.mimetype)) {
            cb(null, true);
        } else {
            req.fileValidationError = "invalid mime type";
            cb(null, false, new Error("invalid mime type"));
        }
    };
};

/**
 *
 * Fields
 * @typedef {Object} Fields
 * @property {String} name - request key name
 * @property {Number} maxCount - maximum file count for upload
 *
 */

/**
 *
 * File Upload
 *
 * @param { String } destination - directory name
 * @param { String[] } mimeFilter - mimeFilter Array
 * @param { Fields[] } fields - Multiple Fields
 *
 * @example
 *  fileUpload('profile', ["image"], [{ name: "image", maxCount: 1 }])
 */
// Text fields (designed HTML descriptions) up to 5 MB, files up to 10 MB
// (B3, B26). Without limits multer cut text fields at 1 MB and let any file
// size through.
const LIMITS = { fieldSize: 5 * 1024 * 1024, fileSize: 10 * 1024 * 1024 };

// Messages of our own filters. Any other error text (file system, storage)
// stays in the log.
const CLIENT_UPLOAD_ERRORS = ["invalid mime type", "Only certain file types are allowed!"];

const LIMIT_MESSAGES = {
    LIMIT_FILE_SIZE: "That file is too large. The limit is 10 MB per file.",
    LIMIT_FIELD_VALUE: "That text is too long to save (5 MB limit).",
    LIMIT_FILE_COUNT: "Too many files.",
    LIMIT_UNEXPECTED_FILE: "Unexpected file field.",
};

// Run a multer middleware and answer its errors with a readable 400, instead
// of letting them reach the generic 500 handler.
const withReadableErrors = (upload) => (req, res, next) => {
    upload(req, res, (err) => {
        if (!err) {
            // multer has just built req.body from the multipart fields, after
            // the global guard ran. Remove operator keys from it here.
            strip(req.body);
            return next();
        }
        let message = "Upload failed.";
        if (err instanceof multer.MulterError) message = LIMIT_MESSAGES[err.code] || message;
        else if (CLIENT_UPLOAD_ERRORS.includes(err.message)) message = err.message;
        else console.error("Upload failed:", err.message);
        return res.status(400).json({ success: false, message });
    });
};

exports.fileUpload = (destination, mimeTypesArray, fields) => {
    return withReadableErrors(multer({
        storage: dest(destination),
        fileFilter: fileFilter(mimeTypesArray),
        limits: LIMITS,
    }).fields(fields));
};

exports.fileUploadArray = (field, subfield, allowedTypes, maxCount) => {
    return multer({
        storage: dest(field),
        fileFilter: function (req, file, cb) {
            const ext = path.extname(file.originalname).toLowerCase();
            if (!allowedTypes.some(type => ext.includes(type))) {
                return cb(new Error('Only certain file types are allowed!'));
            }
            cb(null, true);
        }
    }).fields([
        { name: `${field}[0].${subfield}`, maxCount: 1 },
        { name: `${field}[1].${subfield}`, maxCount: 1 },
        { name: `${field}[2].${subfield}`, maxCount: 1 },
        { name: `${field}[3].${subfield}`, maxCount: 1 },
        { name: `${field}[4].${subfield}`, maxCount: 1 },
        { name: `${field}[5].${subfield}`, maxCount: 1 },
        { name: `${field}[6].${subfield}`, maxCount: 1 },
        { name: `${field}[7].${subfield}`, maxCount: 1 },
        { name: `${field}[8].${subfield}`, maxCount: 1 },
        { name: `${field}[9].${subfield}`, maxCount: 1 },
        { name: `${field}[10].${subfield}`, maxCount: 1 },
        { name: `${field}[11].${subfield}`, maxCount: 1 },
        { name: `${field}[12].${subfield}`, maxCount: 1 },
        { name: `${field}[13].${subfield}`, maxCount: 1 },
        { name: `${field}[14].${subfield}`, maxCount: 1 }
    ]);
};