/** `code` is the API's stable error code. Show it with useApiErrorText(). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    /** Such as which item is short, and how much there is. */
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = "ApiError";
  }
}

type Options = { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown };

async function send(path: string, { method = "GET", body }: Options) {
  // A file is sent as it is, anything else as JSON.
  const isFile = body instanceof Blob;
  const contentType = isFile ? body.type || "application/octet-stream" : "application/json";

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": contentType },
      body: isFile ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", 0);
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const { code = "INTERNAL_ERROR", details } = payload?.error ?? {};
    throw new ApiError(code, response.status, details ?? {});
  }
  return response;
}

async function request(path: string, options: Options) {
  // Nothing at all comes back when there is nothing to say, such as after a step was taken.
  const text = await (await send(path, options)).text();
  return text ? JSON.parse(text) : undefined;
}

function saveAs(address: string, name: string) {
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
}

/** Fetches a file and hands it to the browser to save. */
export async function downloadFile(path: string, name: string) {
  const address = URL.createObjectURL(await (await send(path, {})).blob());
  saveAs(address, name);
  URL.revokeObjectURL(address);
}

/** Fetches a PDF as a Blob so callers can preview it before downloading. */
export const fetchPdfBlob = async (path: string) => (await send(path, {})).blob();

/** Shows a PDF in a tab of its own, or saves it when the browser does not allow that. */
export async function openPdf(path: string, name: string) {
  const address = URL.createObjectURL(await fetchPdfBlob(path));
  if (!window.open(address, "_blank")) saveAs(address, name);
  // The tab needs a moment to load it.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}

/** Calls the API from the browser and returns its `data`. */
export async function api<Data = void>(path: string, options: Options = {}) {
  return (await request(path, options))?.data as Data;
}

export type Page<Row> = { rows: Row[]; page: number; pageSize: number; total: number };

/** One page of a list. */
export async function apiPage<Row>(path: string): Promise<Page<Row>> {
  const { data, meta } = await request(path, {});
  return { rows: data, ...meta };
}
