// The DOM helpers every UI module uses. Text always goes in as text, never as HTML.

export const $ = (id) => document.getElementById(id);

/** A new element with the given properties and children. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** The same for SVG, whose elements take attributes rather than properties. */
export function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}
