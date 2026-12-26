const pathOf = (address: string) => address.split("?")[0]!;
const isForm = (address: string) => /\/(new|edit)$/.test(pathOf(address));
const maxLength = 20;

/**
 * The pages someone came through, the current one last. A page they return to drops everything
 * after it, so "back" never goes in circles. A form is forgotten once it is left: after saving,
 * nobody wants to go back to an empty one.
 */
export function followTrail(trail: string[], here: string) {
  const seen = trail.findIndex((address) => pathOf(address) === pathOf(here));
  const before = seen === -1 ? trail.filter((address) => !isForm(address)) : trail.slice(0, seen);
  return [...before, here].slice(-maxLength);
}

/** The page above another one, for someone who came in through a link or reloaded. */
function parentOf(path: string) {
  const parent = path.slice(0, path.lastIndexOf("/")) || "/";
  // The list of companies is the start page of the platform and has no address of its own.
  return parent === "/platform/companies" ? "/platform" : parent;
}

/** Where "back" leads. Nowhere on the start pages. */
export function backFrom(trail: string[]) {
  const path = pathOf(trail.at(-1)!);
  if (path === "/" || path === "/platform") return undefined;
  return trail.at(-2) ?? parentOf(path);
}
