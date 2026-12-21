export type PhotoView = {
  url: string;
  width: number;
  height: number;
  expiresAt: number;
};
export type PhotoViewType = "THUMBNAIL" | "PREVIEW" | "FULL";
export type PhotoViews = Partial<Record<PhotoViewType, PhotoView>>;

export function freshView(view?: PhotoView | null): view is PhotoView {
  return !!view && view.expiresAt > Date.now() + 10_000;
}

// Intent/nearby preloads share a small queue. Never prefetch full-size files.
// Reuse completed load/decode results only within their signed lifetime.
const images = new Map<
  string,
  {
    view: PhotoView;
    promise: Promise<void>;
    decoded?: boolean;
    promote?: () => void;
  }
>();
const waiting: (() => void)[] = [];
let active = 0;
function pump() {
  while (active < 2 && waiting.length) waiting.shift()!();
}
export function loadPhotoView(
  view: PhotoView,
  priority: "high" | "low" = "high",
) {
  for (const [url, entry] of images)
    if (!freshView(entry.view)) images.delete(url);
  const existing = images.get(view.url);
  if (existing) {
    if (priority === "high") existing.promote?.();
    return existing.promise;
  }
  // Drop speculative work under load; an opened photo can always queue.
  if (priority === "low" && waiting.length >= 4) return Promise.resolve();
  let promote: (() => void) | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    const start = () => {
      active++;
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = priority;
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        image.onload = image.onerror = null;
        active--;
        if (error) {
          images.delete(view.url);
          reject(error);
        } else {
          const entry = images.get(view.url);
          if (entry) entry.decoded = true;
          resolve();
        }
        pump();
      };
      const timeout = setTimeout(() => {
        image.src = "";
        finish(new Error("The image took too long to load. Try again."));
      }, 30_000);
      image.onload = () => {
        void image.decode().then(
          () => finish(),
          () => finish(new Error("The image could not be decoded.")),
        );
      };
      image.onerror = () => finish(new Error("The image could not be loaded."));
      image.src = view.url;
    };
    promote = () => {
      const position = waiting.indexOf(start);
      if (position >= 0) {
        waiting.splice(position, 1);
        waiting.unshift(start);
      }
    };
    if (priority === "high") waiting.unshift(start);
    else waiting.push(start);
    // Schedule after this promise is registered, including synchronously cached images.
    queueMicrotask(pump);
  });
  images.set(view.url, { view, promise, promote });
  while (images.size > 12) images.delete(images.keys().next().value!);
  return promise;
}

export function warmPhotoView(view?: PhotoView | null) {
  if (freshView(view)) void loadPhotoView(view, "low").catch(() => {});
}

export function isDecoded(view?: PhotoView) {
  return freshView(view) && images.get(view.url)?.decoded === true;
}
