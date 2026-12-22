const Sentry = require("@sentry/node");

exports.sendSuccessResponse = (res, message = "Success", status = 200, flag = true) => {
    const response = { ...(typeof message === 'object' ? message : { message }) };
    return res.status(status)
        .json({ ...(flag ? { success: true } : {}), ...response })
}

exports.sendActualErrorResponse = (res, message = "Internal Server Error", status = 500, flag = true) => {
    const response = { ...(typeof message === 'object' ? message : { message }) };
    Sentry.captureException(new Error(message));
    return res.status(status)
        .json({ ...(flag ? { success: false } : {}), ...response })
}

exports.sendErrorResponse = (res, message = "Internal Server Error", status = 500, flag = true, customError = false) => {
    let response;
    if (customError === true) {
        response = { ...(typeof message === 'object' ? message : { message }) };
    } else {
        const actualMessage = typeof message === 'object' && message?.message
            ? message.message
            : String(message);
        // The internal text (database, storage, file paths) goes to the log.
        // Clients see it only when NODE_ENV says development or test: a
        // server with no NODE_ENV at all must not show it.
        console.error("Request failed:", actualMessage);
        const showDetail = ["development", "test"].includes(process.env.NODE_ENV);
        response = {
            message: "An error occurred. Please contact support or try again later.",
            ...(showDetail ? { actualMessage } : {}),
        };
    };

    if (typeof message === 'object') {
        // Log the error to Sentry 
        Sentry.captureException(new Error(message));
    }

    return res.status(status)
        .json({ ...(flag ? { success: false } : {}), ...response })
}