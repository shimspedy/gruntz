export type Fields = Record<string, unknown>;
export const record = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const allowed = (body: Fields, keys: string[]) => Object.keys(body).every((k) => keys.includes(k));
export const limit = 16 * 1024 * 1024;
export const respond = (status: number, data: Fields) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
export const fail = (status: number, code: string) => respond(status, { code });

// Read only as much as the route permits, including for chunked requests.
// Never pass through an unbounded body or arbitrary keys to the merge code.
export async function readObject(req: Request, max: number): Promise<Fields | Response> {
  if (
    !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '') ||
    req.headers.has('content-encoding')
  ) return fail(415, 'json_required');
  if (Number(req.headers.get('content-length')) > max) return fail(413, 'too_large');
  const reader = req.body?.getReader();
  if (!reader) return fail(400, 'invalid_request');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let value = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) {
        await reader.cancel();
        return fail(413, 'too_large');
      }
      value += decoder.decode(chunk.value, { stream: true });
    }
    const parsed = JSON.parse(value + decoder.decode(), (key, v) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw Error();
      return v;
    });
    if (record(parsed)) return parsed;
  } catch { /* malformed or truncated */ }
  return fail(400, 'invalid_request');
}
