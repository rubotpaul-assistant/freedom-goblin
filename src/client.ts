/** A refused request, with the field the server pointed at. */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly field: string | null = null,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const request: RequestInit = { ...options };
  if (options?.body) request.headers = { "content-type": "application/json" };
  const response = await fetch(`/api${path}`, request);
  const body = (await response.json()) as {
    ok: boolean;
    data: T;
    error?: { message: string; field?: string | null };
  };
  if (!body.ok)
    throw new ApiError(
      body.error?.message ?? "Request failed",
      body.error?.field ?? null,
    );
  return body.data;
}

export function send<T>(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<T> {
  return api<T>(path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** Read every page of a list. */
export async function loadAll<T>(path: string): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: T[]; next_cursor: string | null } = await api(
      `${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    all.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return all;
}

export function messageOf(reason: unknown) {
  return reason instanceof Error
    ? reason.message
    : "The operation could not be completed.";
}
