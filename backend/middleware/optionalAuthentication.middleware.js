const { sessionFromRequest } = require("./sessionUser");

// For public routes that behave a little differently for a signed-in user
// (their own draft, or tagging an event sign-up with their account). A valid
// token sets req.user exactly as the authentication middleware does; a
// missing, expired or invalid token simply leaves the request anonymous.
module.exports = async (req, res, next) => {
    try {
        const session = await sessionFromRequest(req);
        if (session.user) req.user = session.user;
    } catch (error) {
        // Anonymous on any token or database problem.
    }
    return next();
};
