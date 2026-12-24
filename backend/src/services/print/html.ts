/** HTML that is safe to put into a page. Everything else is escaped. */
export class Html {
  constructor(readonly text: string) {}
}

type Value = Html | string | number | null | undefined | false | Value[];

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escape = (text: string) => text.replace(/[&<>"']/g, (sign) => entities[sign]!);

function render(value: Value): string {
  if (Array.isArray(value)) return value.map(render).join("");
  if (value instanceof Html) return value.text;
  return value === null || value === undefined || value === false ? "" : escape(String(value));
}

/** html`<p>${name}</p>`: names, notes and other text can never become part of the page's code. */
export const html = (strings: TemplateStringsArray, ...values: Value[]) =>
  new Html(strings.reduce((all, part, index) => all + render(values[index - 1]) + part));
