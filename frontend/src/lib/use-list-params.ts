import { useSearchParams } from "next/navigation";

/**
 * Keeps search, filters, sorting and page number in the address, so a reload or a shared link
 * shows the same list.
 */
export function useListParams() {
  const params = useSearchParams();

  /** An empty value removes the entry. Any change except of the page itself starts at page 1. */
  function change(changes: Record<string, string>) {
    const next = new URLSearchParams(window.location.search);
    if (!("page" in changes)) next.delete("page");
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    window.history.replaceState(null, "", `${window.location.pathname}?${next}`);
  }

  return [params, change] as const;
}

/** The part of the address that a list sends to the API. */
export const pickParams = (params: URLSearchParams, names: string[]) =>
  new URLSearchParams([...params].filter(([name]) => names.includes(name))).toString();
