import { describe, expect, test } from "bun:test";
import { readBodyUpTo } from "../src/server/body";

const encoder = new TextEncoder();

/**
 * A request whose body arrives in `chunks`, as a chunked upload does. It
 * records how many chunks were read and whether the reader cancelled.
 */
function streamed(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  const seen = { pulled: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks[seen.pulled];
        if (!chunk) {
          controller.close();
          return;
        }
        seen.pulled += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        seen.cancelled = true;
      },
    },
    // Pull only when the reader asks, so `pulled` counts what it read.
    { highWaterMark: 0 },
  );
  const request = new Request("https://fitness.test/api/health/import", {
    method: "POST",
    headers,
    body,
  });
  return { request, seen };
}

describe("readBodyUpTo", () => {
  test("joins the chunks, including a character split between two", async () => {
    // "é" is two bytes in UTF-8; the split puts one in each chunk.
    const bytes = encoder.encode('{"name":"Café au lait"}');
    const split = bytes.indexOf(0xc3) + 1;
    const { request } = streamed([bytes.slice(0, split), bytes.slice(split)]);
    expect(await readBodyUpTo(request, bytes.byteLength)).toBe(
      '{"name":"Café au lait"}',
    );
  });

  test("counts bytes, not characters, against the limit", async () => {
    const text = "ééééé";
    expect(
      await readBodyUpTo(streamed([encoder.encode(text)]).request, 10),
    ).toBe(text);
    expect(
      await readBodyUpTo(streamed([encoder.encode(text)]).request, 9),
    ).toBeNull();
  });

  test("stops reading once a body without a length passes the limit", async () => {
    const chunk = encoder.encode("x".repeat(400));
    const { request, seen } = streamed([chunk, chunk, chunk, chunk]);
    expect(await readBodyUpTo(request, 1000)).toBeNull();
    expect(seen.pulled).toBe(3);
    expect(seen.cancelled).toBe(true);
  });

  test("goes by the bytes read when the declared length is too small", async () => {
    const chunk = encoder.encode("x".repeat(600));
    const { request, seen } = streamed([chunk, chunk], {
      "content-length": "10",
    });
    expect(await readBodyUpTo(request, 1000)).toBeNull();
    expect(seen.cancelled).toBe(true);
  });

  test("refuses a declared length over the limit without reading", async () => {
    const { request, seen } = streamed([encoder.encode("{}")], {
      "content-length": "1001",
    });
    expect(await readBodyUpTo(request, 1000)).toBeNull();
    expect(seen.pulled).toBe(0);
    expect(request.bodyUsed).toBe(false);
  });

  test("reads a request without a body as empty", async () => {
    const request = new Request("https://fitness.test/api/health/import", {
      method: "POST",
    });
    expect(await readBodyUpTo(request, 1000)).toBe("");
  });
});
