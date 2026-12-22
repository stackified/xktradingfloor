// A request URL for the access log. Values of sensitive query parameters
// (the password-reset token) are replaced, so they are not stored in logs.
const SENSITIVE = /([?&](?:token|code|key|password|secret)=)[^&#]*/gi;

module.exports = function safeLogUrl(url) {
    return String(url || "").replace(SENSITIVE, "$1[redacted]");
};
