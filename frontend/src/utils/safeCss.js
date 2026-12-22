// CSS text for a <style> element.
// In the browser React writes it as a text node, which is safe. The
// prerender then serialises the page to static HTML, and there the text of a
// <style> element is not escaped: CSS that holds "</style>" would close the
// tag and inject markup. "\3c " is the CSS escape for "<" and means the same
// in selectors, strings and url() values, so no rule changes its meaning.
export function cssForStyleTag(css) {
  return typeof css === "string" ? css.replace(/</g, "\\3c ") : "";
}
