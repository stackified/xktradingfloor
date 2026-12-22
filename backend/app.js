var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');
var indexRouter = require('./routes/index');
const middleware = require("./middleware");
const database = require("./utils/database");

var app = express();

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// Request log. Values of sensitive query parameters (the password-reset
// token) are not written to the log.
logger.token('safe-url', (req) => require('./utils/safeLogUrl')(req.originalUrl || req.url));
app.use(logger(':method :safe-url :status :response-time ms - :res[content-length]'));
// Designed HTML pages can be several MB (B3).
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: false, limit: "5mb" }));
app.use(cookieParser());
app.use(middleware);
app.use(express.static(path.join(__dirname, 'public')));

// database connection
database.connect();

// backend/jobs/ was never committed, so requiring "./jobs/spreadCron" crashed
// every deploy since July (B1). The service has always exported the cron.
const { startSpreadCron } = require("./services/spreadScraper.service");
startSpreadCron();

app.use('/', indexRouter);

// catch 404 and forward to error handler
app.use(function (req, res, next) {
  next(createError(404));
});

// error handler
app.use(function (err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  // render the error page
  // res.render('error');
  // A 4xx text is written for the client (404, a body that is too large or
  // not JSON). Any other error text stays in the log.
  const status = Number(err.status) || 500;
  if (status >= 500) console.error('Unhandled error:', err.message);
  res.status(status).json({
    success: false,
    message: status < 500 ? err.message : 'An error occurred. Please contact support or try again later.'
  });
});

// A promise that rejects outside a try/catch (an async route or middleware)
// is written to the log. It must not stop the server for every user.
if (!process.listenerCount('unhandledRejection')) {
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection:', reason && reason.message ? reason.message : reason);
  });
}

module.exports = app;
