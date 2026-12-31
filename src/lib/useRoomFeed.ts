import { useCallback, useEffect, useRef, useState } from "react";
import { fetchStreamUrl, openRoomStream } from "@/lib/roomStream";
import type { TvPoll, TvState } from "@/lib/tv";

const FAST_POLL_MS = 1200;
const IDLE_POLL_MS = 4000;
// With instant updates on, polling is only a safety net.
const STREAMING_POLL_MS = 5000;
const DORMANT_POLL_MS = 30_000;
const DORMANT_AFTER_MS = 20 * 60 * 1000;
export const FAILURES_BEFORE_WARNING = 3;
// The scoring device checks in every 20s even when nothing changes.
export const STALE_AFTER_MS = 50_000;

export type RoomFeed = {
  version: number;
  state: TvState | null;
  // This device's clock at the moment the server received the state.
  receivedAt: number;
  missing: boolean;
  failures: number;
  // This phone's seat now belongs to another phone.
  seatLost: boolean;
};

const EMPTY_FEED: RoomFeed = {
  version: 0,
  state: null,
  receivedAt: 0,
  missing: false,
  failures: 0,
  seatLost: false,
};

// Follows a room's score, for TVs and for controller phones (which pass
// their seat key). `refresh` checks right away when
// updates aren't streaming in.
export function useRoomFeed(roomId: string, seatKey: string | null = null) {
  const [feed, setFeed] = useState<RoomFeed>(EMPTY_FEED);
  const refreshRef = useRef<() => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let polling = false;
    let pollAgain = false;
    let streaming = false;
    let current = EMPTY_FEED;
    let lastActivity = Date.now();

    function update(next: RoomFeed) {
      current = next;
      if (!cancelled) setFeed(next);
    }

    function accept(version: number, state: TvState, ageMs: number) {
      // Streamed and polled updates can cross paths; never step backwards.
      if (version <= current.version) return;
      lastActivity = Date.now();
      update({ ...current, version, state, receivedAt: Date.now() - ageMs, missing: false, failures: 0 });
    }

    async function poll() {
      clearTimeout(timer);
      if (polling) {
        pollAgain = true;
        return;
      }
      polling = true;
      try {
        const res = await fetch(`/api/tv/${roomId}?v=${current.version}`, {
          headers: seatKey ? { "x-seat-key": seatKey } : undefined,
          cache: "no-store",
        });
        if (res.status === 404) {
          update({ ...EMPTY_FEED, missing: true });
        } else if (!res.ok) {
          throw new Error("poll failed");
        } else {
          const data: TvPoll = await res.json();
          if (!("unchanged" in data)) accept(data.version, data.state, data.ageMs);
          const seatLost = data.seatLost === true;
          if (current.failures > 0 || current.missing || current.seatLost !== seatLost) {
            update({ ...current, failures: 0, missing: false, seatLost });
          }
        }
      } catch {
        update({ ...current, failures: current.failures + 1 });
      }
      polling = false;
      if (cancelled) return;
      if (pollAgain) {
        pollAgain = false;
        poll();
        return;
      }

      // Slow right down once nothing has happened for a while, so a TV
      // left on overnight isn't asking every second.
      const dormant = Date.now() - lastActivity > DORMANT_AFTER_MS;
      const live = current.state?.phase === "playing" || current.state?.phase === "setup";
      timer = setTimeout(
        poll,
        dormant && !seatKey
          ? DORMANT_POLL_MS
          : streaming
          ? STREAMING_POLL_MS
          : live
          ? FAST_POLL_MS
          : IDLE_POLL_MS
      );
    }

    // The stream delivers the news by itself.
    refreshRef.current = () => {
      if (!streaming) poll();
    };
    poll();

    const stream = openRoomStream({
      getUrl: () => fetchStreamUrl(roomId),
      onMessage: (data) => {
        const { version, state } = data as { version: number; state: TvState };
        accept(version, state, 0);
      },
      // Either way, check now: to catch what was missed, or to speed up.
      onConnected: (connected) => {
        if (connected === streaming) return;
        streaming = connected;
        poll();
      },
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stream.close();
    };
  }, [roomId, seatKey]);

  const refresh = useCallback(() => refreshRef.current(), []);
  return { feed, refresh };
}

export function useNow(): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const interval = setInterval(tick, 500);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, []);
  return now;
}
