// Removes MongoDB operator keys (keys that start with "$") from the request
// body, query and params, at any depth. A client must never be able to send
// { "email": { "$ne": null } } into a database filter or update.
// Multipart bodies are parsed later by multer; the upload middleware calls
// strip() on them. Controllers must still check the type of each value they
// put in a filter.
const MAX_DEPTH = 20;

function strip(value, depth = 0) {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) {
        // Deeper than any real request: empty it rather than leave it unchecked.
        if (depth >= MAX_DEPTH) value.length = 0;
        else value.forEach((item) => strip(item, depth + 1));
        return value;
    }
    for (const key of Object.keys(value)) {
        if (depth >= MAX_DEPTH || key.startsWith("$") || key === "__proto__" || key === "constructor" || key === "prototype") {
            delete value[key];
        } else {
            strip(value[key], depth + 1);
        }
    }
    return value;
}

module.exports = function stripOperators(req, res, next) {
    strip(req.body);
    strip(req.query);
    strip(req.params);
    next();
};

module.exports.strip = strip;
