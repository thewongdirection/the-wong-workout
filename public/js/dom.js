// The two DOM helpers every UI module uses. Text always goes in as text, never as HTML.

export const $ = (id) => document.getElementById(id);

/** A new element with the given properties and children. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
