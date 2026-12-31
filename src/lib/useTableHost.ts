import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { fetchStreamUrl, openRoomStream } from "@/lib/roomStream";
import { SEAT_CLAIMED_MS, SEAT_CONNECTED_MS, type TableActionMessage, type TableHostPoll } from "@/lib/table";
import type { TvRoom } from "@/lib/tv";

const POLL_MS = 1000;
const STREAMING_POLL_MS = 5000;
const FAILURE_POLL_MS = 3000;

// Player id -> whether that player's phone is connected right now. Seats
// nobody has claimed (or whose phone is long gone) aren't listed.
export type PhoneSeats = Record<string, boolean>;

const sameSeats = (a: PhoneSeats, b: PhoneSeats) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((id) => a[id] === b[id]);

// The board's half of phone controllers: collects what phones asked for and
// hands each request to `apply`, one at a time. The same request can arrive
// twice (streamed and polled), so `apply` has to ignore repeats.
export function useTableHost({
  room,
  active,
  cursorRef,
  apply,
}: {
  room: TvRoom | null;
  active: boolean;
  // Last request collected from the server, kept by the caller so it can
  // be saved with the game.
  cursorRef: React.RefObject<number>;
  apply: (message: TableActionMessage) => void;
}): PhoneSeats {
  const [seats, setSeats] = useState<PhoneSeats>({});
  const applyRef = useRef(apply);
  useLayoutEffect(() => {
    applyRef.current = apply;
  });

  useEffect(() => {
    if (!room || !active) return;
    const { id, hostKey } = room;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let polling = false;
    let streaming = false;

    async function poll() {
      clearTimeout(timer);
      if (polling) return;
      polling = true;
      let wait = streaming ? STREAMING_POLL_MS : POLL_MS;
      try {
        const res = await fetch(`/api/table/${id}/actions?after=${cursorRef.current}`, {
          headers: { "x-host-key": hostKey },
          cache: "no-store",
        });
        if (!res.ok) throw new Error("poll failed");
        const data: TableHostPoll = await res.json();
        if (cancelled) return;
        for (const action of data.actions) {
          applyRef.current(action);
          cursorRef.current = Math.max(cursorRef.current, action.seq);
        }
        if (data.more) wait = 0;
        const next: PhoneSeats = {};
        for (const seat of data.seats) {
          if (seat.ageMs < SEAT_CLAIMED_MS) next[seat.playerId] = seat.ageMs < SEAT_CONNECTED_MS;
        }
        setSeats((prev) => (sameSeats(prev, next) ? prev : next));
      } catch {
        wait = FAILURE_POLL_MS;
      } finally {
        polling = false;
      }
      if (!cancelled) timer = setTimeout(poll, wait);
    }

    poll();
    const stream = openRoomStream({
      getUrl: () => fetchStreamUrl(id, hostKey),
      onMessage: (data) => {
        for (const action of data as TableActionMessage[]) applyRef.current(action);
      },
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
  }, [room, active, cursorRef]);

  return seats;
}
