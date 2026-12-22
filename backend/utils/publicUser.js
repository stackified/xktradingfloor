// Fields of a user record that never leave the API.
const PRIVATE_USER_FIELDS = [
    "password",
    "resetPasswordToken",
    "resetPasswordExpiry",
    "lastPasswordResetRequestedAt",
    "tokenVersion",
];

// For .select(): "-password -resetPasswordToken ..."
const PRIVATE_USER_SELECT = PRIVATE_USER_FIELDS.map((f) => `-${f}`).join(" ");

// A plain copy of a user document or object without the private fields.
function publicUser(user) {
    if (!user) return user;
    const plain = typeof user.toObject === "function" ? user.toObject() : { ...user };
    for (const field of PRIVATE_USER_FIELDS) delete plain[field];
    return plain;
}

module.exports = { publicUser, PRIVATE_USER_FIELDS, PRIVATE_USER_SELECT };
