/** Calls the API and turns any failure into a sentence the page can show. */
export async function request<T>(url: string, init?: RequestInit): Promise<{ status: number; data: T }> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error("Couldn't reach MXray. Check that it's running and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Something went wrong (error ${response.status}).`);
  return { status: response.status, data: data as T };
}

export const postJson = <T,>(url: string, body: unknown) =>
  request<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");
