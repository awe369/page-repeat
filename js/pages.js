// The stored HTML of one page -> safe DOM. Highlight offsets count characters in this result,
// so everything that shows or exports a page must come through here.
export function cleanPage(html) {
  return window.DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true, SANITIZE_DOM: false, ADD_ATTR: ['value'],
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'video', 'audio', 'link'],
  });
}
