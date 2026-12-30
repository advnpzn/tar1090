import { expect, it, vi } from "vitest";
import { watchPhoto } from "./photos";

it("shares photo requests, prefers details and drops offscreen tiles", async () => {
  vi.useFakeTimers();
  const item = {
    thumbnail: { src: "https://photos.test/aircraft.jpg" },
    link: "https://photos.test/aircraft",
    photographer: "Test",
  };
  const request = vi.fn(async (_url: string) =>
    Response.json({ photos: [item] }),
  );
  vi.stubGlobal("fetch", request);
  try {
    const receive = vi.fn();
    const detail = vi.fn();
    watchPhoto("~123456", receive);
    watchPhoto("abc001", receive);
    watchPhoto("ABC001", detail, true);
    const cancel = watchPhoto("abc002", receive);
    watchPhoto("abc003", receive);
    watchPhoto("abc004", receive, true);
    cancel?.();
    await vi.advanceTimersByTimeAsync(10);
    expect(request).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenCalledExactlyOnceWith(item);
    expect(detail).toHaveBeenCalledExactlyOnceWith(item);
    watchPhoto("abc001", receive);
    expect(receive).toHaveBeenLastCalledWith(item);
    expect(receive).toHaveBeenCalledTimes(2);
    await vi.runAllTimersAsync();
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/aircraft/abc001/photo",
      "/api/v1/aircraft/abc004/photo",
      "/api/v1/aircraft/abc003/photo",
    ]);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
