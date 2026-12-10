// Last line of defence for stored HTML that the site renders with
// dangerouslySetInnerHTML (blog posts, company descriptions, events).
// The API also sanitises on save, but content can reach the page in other
// ways (older records, escaped markup that richText.js "repairs" back into
// tags), so every render goes through DOMPurify here.
//
// A private DOMPurify instance is used: designedHtml.js adds hooks to the
// shared one, and the two must not change each other's behaviour.

import createDOMPurify from "dompurify";

const VIDEO_HOSTS = /^https:\/\/(www\.)?(youtube\.com|youtube-nocookie\.com)\/embed\//i;

let instance = null;
function purifier() {
  if (instance) return instance;
  if (typeof window === "undefined") return null;
  instance = createDOMPurify(window);
  instance.addHook("uponSanitizeElement", (node, data) => {
    // Only video embeds from YouTube keep their iframe.
    if (data.tagName === "iframe" && !VIDEO_HOSTS.test(node.getAttribute?.("src") || "")) {
      node.remove();
    }
  });
  instance.addHook("afterSanitizeAttributes", (node) => {
    // A link that opens a new tab must not hand over window.opener.
    if (node.tagName === "A" && node.getAttribute("target") === "_blank") {
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
  return instance;
}

export function sanitizeRichHtml(html) {
  if (typeof html !== "string" || !html) return "";
  const purify = purifier();
  // No DOM (build scripts, tests in plain Node): render nothing rather than
  // unchecked markup.
  if (!purify) return "";
  return purify.sanitize(html, {
    USE_PROFILES: { html: true },
    ADD_TAGS: ["iframe"],
    ADD_ATTR: ["target", "allow", "allowfullscreen", "frameborder"],
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "object", "embed"],
  });
}
