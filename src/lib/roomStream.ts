// Browser side of the instant updates. Keeps one listening connection open
// and reports whether it's up; callers poll faster while it isn't, and
// polling also covers anything missed during a reconnect.
const MIN_RETRY_MS = 2000;
const MAX_RETRY_MS = 30_000;

export function openRoomStream({
  getUrl,
  onMessage,
  onConnected,
}: {
  getUrl: () => Promise<string | null>;
  onMessage: (data: unknown) => void;
  onConnected: (connected: boolean) => void;
}): { close: () => void } {
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = MIN_RETRY_MS;
  let attempt = 0;
  let closed = false;

  function drop() {
    source?.close();
    source = null;
    onConnected(false);
  }

  async function connect() {
    clearTimeout(timer);
    drop();
    const mine = ++attempt;
    let url: string | null;
    try {
      url = await getUrl();
    } catch {
      if (!closed && mine === attempt) retry();
      return;
    }
    // null means realtime isn't set up, so there's nothing to retry.
    if (closed || mine !== attempt || !url) return;

    source = new EventSource(url);
    source.onopen = () => {
      retryMs = MIN_RETRY_MS;
      onConnected(true);
    };
    source.onmessage = (event) => {
      try {
        const { data } = JSON.parse(event.data);
        onMessage(typeof data === "string" ? JSON.parse(data) : data);
      } catch {
        // Not one of ours.
      }
    };
    // Reconnect by hand: the browser would reuse the same address, whose
    // token may be what expired.
    source.onerror = () => {
      drop();
      retry();
    };
  }

  function retry() {
    clearTimeout(timer);
    timer = setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  }

  // Phones cut connections while locked, often without saying so.
  function handleVisibility() {
    if (document.visibilityState === "visible") connect();
  }

  connect();
  document.addEventListener("visibilitychange", handleVisibility);
  return {
    close() {
      closed = true;
      clearTimeout(timer);
      source?.close();
      document.removeEventListener("visibilitychange", handleVisibility);
    },
  };
}

export async function fetchStreamUrl(roomId: string, hostKey?: string): Promise<string | null> {
  const res = await fetch(`/api/tv/${roomId}/stream`, {
    headers: hostKey ? { "x-host-key": hostKey } : undefined,
    cache: "no-store",
  });
  if (!res.ok) throw new Error("No stream");
  return (await res.json()).url;
}
