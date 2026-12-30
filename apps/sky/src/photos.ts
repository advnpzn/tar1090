import { api, HttpError } from "./data";

export type Photo = {
  thumbnail: { src: string };
  link: string;
  photographer: string;
};

type Listener = (photo?: Photo) => void;
type Job = {
  listeners: Set<Listener>;
  priority: boolean;
  retries: number;
};
const pending = new Map<string, Job>();
const cache = new Map<string, { photo?: Photo; expires: number }>();
let running = false;

// The Pi allows one new provider lookup per second. Only visible tiles stay in
// the queue. Details share an in-flight request or go to the front of the line.
async function processQueue() {
  if (running) return;
  running = true;
  try {
    while (pending.size) {
      const [code, job] =
        [...pending].find(([, item]) => item.priority) ??
        pending.entries().next().value!;
      const start = performance.now();
      let photo: Photo | undefined;
      try {
        const result = await api<{ photos: Photo[] }>(
          "aircraft/" + code + "/photo",
        );
        const first = result.photos[0];
        if (
          first?.thumbnail?.src?.startsWith("https://") &&
          first.link?.startsWith("https://") &&
          first.photographer
        )
          photo = first;
        if (cache.size >= 160) cache.delete(cache.keys().next().value!);
        cache.set(code, {
          photo,
          expires: Date.now() + (photo ? 3600000 : 60000),
        });
      } catch (error) {
        if (
          error instanceof HttpError &&
          error.status === 429 &&
          job.retries++ < 2
        ) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
          continue;
        }
      }
      // A tile can be replaced by a detail view during the request.
      const current = pending.get(code);
      pending.delete(code);
      current?.listeners.forEach((receive) => receive(photo));
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, 1050 - (performance.now() - start))),
      );
    }
  } finally {
    running = false;
  }
}

export function watchPhoto(hex: string, receive: Listener, priority = false) {
  const code = hex.toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(code)) return;
  const hit = cache.get(code);
  if (hit && hit.expires > Date.now()) {
    receive(hit.photo);
    return;
  }
  const job = pending.get(code) ?? {
    listeners: new Set<Listener>(),
    priority,
    retries: 0,
  };
  job.priority ||= priority;
  job.listeners.add(receive);
  pending.set(code, job);
  void processQueue();
  return () => {
    job.listeners.delete(receive);
    if (!job.listeners.size && pending.get(code) === job) pending.delete(code);
  };
}
