export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
  ) {
    super(`API request failed (${status})`);
    this.name = "ApiError";
  }
}

/** Browser-only helper for same-origin Next.js Route Handlers. */
export async function apiRequest<T>(
  path: `/api/${string}`,
  init?: RequestInit,
): Promise<T | undefined> {
  if (!path.startsWith("/api/")) throw new Error("Expected an /api/ path");
  const response = await fetch(path, {
    ...init,
    headers: {
      Accept: "application/json",
      ...Object.fromEntries(new Headers(init?.headers)),
    },
  });
  if (!response.ok) throw new ApiError(response.status, await response.text());
  if (response.status === 204) return undefined;
  return response.json() as Promise<T>;
}
