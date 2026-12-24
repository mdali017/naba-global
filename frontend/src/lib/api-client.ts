/** `code` is the API's stable error code. Show it with useApiErrorText(). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

type Options = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown };

async function request(path: string, { method = "GET", body }: Options) {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", 0);
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new ApiError(payload?.error?.code ?? "INTERNAL_ERROR", response.status);
  }
  return response.status === 204 ? undefined : response.json();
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
