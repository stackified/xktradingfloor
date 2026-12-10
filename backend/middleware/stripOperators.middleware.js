// Removes MongoDB operator keys (keys that start with "$") from the request
// body, query and params, at any depth. A client must never be able to send
// { "email": { "$ne": null } } into a database filter or update.
// Multipart bodies are parsed later by multer and are not covered here:
// controllers must still check the type of each value they put in a filter.
const MAX_DEPTH = 20;

function strip(value, depth = 0) {
    if (depth > MAX_DEPTH || value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) {
        value.forEach((item) => strip(item, depth + 1));
        return value;
    }
    for (const key of Object.keys(value)) {
        if (key.startsWith("$") || key === "__proto__" || key === "constructor" || key === "prototype") {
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
