const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
  ) {
    super(`API request failed (${status})`);
    this.name = "ApiError";
  }
}

/** Relative API paths only. Authentication will follow the backend contract. */
export async function apiRequest<T>(
  path: `/${string}`,
  init?: RequestInit,
): Promise<T | undefined> {
  if (path.startsWith("//")) throw new Error("Expected a relative API path");
  const response = await fetch(`${API_URL.replace(/\/+$/, "")}${path}`, {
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
