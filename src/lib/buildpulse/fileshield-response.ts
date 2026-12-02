export async function readFileshieldResult(response: Response): Promise<Record<string, unknown>> {
  const maxBytes = 4096;
  const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const length = Number(response.headers.get("content-length") || 0);
  if (!response.ok || response.redirected || type !== "application/json" || !Number.isSafeInteger(length) || length < 1 || length > maxBytes || !response.body) {
    throw new Error("invalid scanner response");
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - size) {
        void reader.cancel().catch(() => {});
        throw new Error("oversized scanner response");
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  if (size !== length) throw new Error("scanner response length mismatch");
  const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid scanner result");
  return parsed as Record<string, unknown>;
}
