import React from "react";
import { Helmet } from "react-helmet-async";
import { safeJsonLd } from "../../utils/safeJsonLd.js";

const SITE_URL = "https://xktradingfloor.com";
const SITE_NAME = "XK Trading Floor";
const DEFAULT_OG_IMAGE = `${SITE_URL}/assets/logo_og.jpeg`;
const DEFAULT_DESCRIPTION =
  "Learn trading, compare brokers, discover prop firms, and read unbiased reviews from real traders.";
const TWITTER_HANDLE = "@XK_Capital";

function absolute(url) {
  if (!url) return null;
  if (url.startsWith("http")) return url;
  return `${SITE_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

// index.html ships fallback canonical, description, Open Graph and Twitter
// tags for crawlers that do not run JavaScript. Once Helmet has written the
// page's own (marked data-rh), drop the fallbacks so a rendered page never
// carries two of each. Other routes already lose them in index.html's inline
// script; this covers the hydrated homepage.
const FALLBACK_TAGS =
  'link[rel="canonical"]:not([data-rh]), meta[name="description"]:not([data-rh]), ' +
  'meta[property^="og:"]:not([data-rh]), meta[name^="twitter:"]:not([data-rh])';

function dropFallbackTags() {
  document.querySelectorAll(FALLBACK_TAGS).forEach((el) => el.remove());
}

function Seo({
  title,
  description = DEFAULT_DESCRIPTION,
  path = "",
  image = DEFAULT_OG_IMAGE,
  type = "website",
  noindex = false,
  jsonLd = null,
  keywords,
  author,
  publishedTime,
  modifiedTime,
  canonical: canonicalOverride,
}) {
  const fullTitle = title
    ? `${title} | ${SITE_NAME}`
    : `${SITE_NAME} | Trusted Forex, Prop Firm & Crypto Reviews`;
  // An explicit canonicalUrl (e.g. syndicated content) wins over the path.
  const canonical = absolute(canonicalOverride || path || "/");
  const ogImage = absolute(image);

  const jsonLdArray = Array.isArray(jsonLd) ? jsonLd : jsonLd ? [jsonLd] : [];

  return (
    <Helmet prioritizeSeoTags onChangeClientState={dropFallbackTags}>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      {keywords && <meta name="keywords" content={keywords} />}
      {author && <meta name="author" content={author} />}
      <link rel="canonical" href={canonical} />
      {noindex && <meta name="robots" content="noindex,nofollow" />}

      {/* Open Graph */}
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:type" content={type} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={canonical} />
      <meta property="og:image" content={ogImage} />
      {publishedTime && (
        <meta property="article:published_time" content={publishedTime} />
      )}
      {modifiedTime && (
        <meta property="article:modified_time" content={modifiedTime} />
      )}

      {/* Twitter */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:site" content={TWITTER_HANDLE} />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={ogImage} />

      {jsonLdArray.map((data, i) => (
        <script type="application/ld+json" key={`jsonld-${i}`}>
          {safeJsonLd(data)}
        </script>
      ))}
    </Helmet>
  );
}

export default Seo;
export { SITE_URL, SITE_NAME };
