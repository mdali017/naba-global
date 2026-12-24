/** Only a path inside this app, so a crafted sign-in link cannot lead to another site. */
export function safePath(value: unknown) {
  return typeof value === "string" && /^\/(?![/\\])/.test(value) ? value : "/";
}
