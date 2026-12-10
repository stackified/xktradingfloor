// JSON for a <script type="application/ld+json"> block.
// JSON.stringify does not escape "<", so a title that contains "</script>"
// would close the script tag and inject markup into the page (and into the
// prerendered static HTML). The escaped form is the same JSON value.
const ESCAPES = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
};

export function safeJsonLd(data) {
  return JSON.stringify(data).replace(/[<>&]/g, (ch) => ESCAPES[ch]);
}
