import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SentAction, TableAction } from "@/lib/table";

const RETRY_MS = 2000;
// Sent but the board hasn't confirmed it: send again (repeats are ignored).
const RESEND_AFTER_MS = 6000;

export type Seat = { playerId: string; seatKey: string };

type Pending = SentAction & { sentAt: number | null };

const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

// Folds a tap into the previous one if that hasn't left the phone yet, so
// a flurry of taps goes out as one request.
function merge(last: Pending | undefined, action: TableAction): TableAction | null {
  if (!last || last.sentAt !== null) return null;
  const prev = last.action;
  if (!("delta" in prev) || !("delta" in action) || prev.type !== action.type) return null;
  if (prev.type === "commanderDamage" && action.type === "commanderDamage" && prev.fromId !== action.fromId) {
    return null;
  }
  return { ...action, delta: prev.delta + action.delta };
}

// A phone's taps on their way to the board. Returns the game as it will
// look once the board has caught up, so the phone never waits on the network.
// `predict` has to be the same function every time.
export function useController<Game extends { gameId: string; acks?: string[] }>({
  roomId,
  seat,
  game,
  predict,
  refresh,
  onSeatLost,
}: {
  roomId: string;
  seat: Seat;
  game: Game;
  predict: (game: Game, playerId: string, action: TableAction) => Game;
  refresh: () => void;
  onSeatLost: () => void;
}): { game: Game; send: (action: TableAction) => void } {
  const { playerId, seatKey } = seat;
  const [pending, setPending] = useState<Pending[]>([]);
  // The queue the sender works from; `pending` mirrors it for rendering.
  const queueRef = useRef<Pending[]>([]);
  const sendingRef = useRef(false);
  const callbacksRef = useRef({ refresh, onSeatLost });
  useEffect(() => {
    callbacksRef.current = { refresh, onSeatLost };
  });

  const setQueue = useCallback((next: Pending[]) => {
    queueRef.current = next;
    setPending(next);
  }, []);

  const flush = useCallback(async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      for (;;) {
        const batch = queueRef.current.filter((p) => p.sentAt === null).slice(0, 50);
        if (batch.length === 0) break;
        const ids = new Set(batch.map((p) => p.id));
        const mark = (sentAt: number | null) =>
          setQueue(queueRef.current.map((p) => (ids.has(p.id) ? { ...p, sentAt } : p)));
        mark(Date.now());
        try {
          const res = await fetch(`/api/table/${roomId}/actions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              seatKey,
              actions: batch.map(({ id, gameId, action }) => ({ id, gameId, action })),
            }),
          });
          if (res.status === 403) {
            setQueue([]);
            callbacksRef.current.onSeatLost();
            break;
          }
          if (!res.ok) throw new Error("send failed");
          callbacksRef.current.refresh();
        } catch {
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
          mark(null);
        }
      }
    } finally {
      sendingRef.current = false;
    }
  }, [roomId, seatKey, setQueue]);

  // Drop what the board has confirmed, and anything meant for a past game.
  const { gameId, acks } = game;
  useEffect(() => {
    const done = new Set(acks);
    const left = queueRef.current.filter((p) => p.gameId === gameId && !done.has(p.id));
    if (left.length !== queueRef.current.length) setQueue(left);
  }, [gameId, acks, setQueue]);

  useEffect(() => {
    const interval = setInterval(() => {
      const cutoff = Date.now() - RESEND_AFTER_MS;
      if (sendingRef.current || !queueRef.current.some((p) => p.sentAt !== null && p.sentAt < cutoff)) return;
      setQueue(
        queueRef.current.map((p) => (p.sentAt !== null && p.sentAt < cutoff ? { ...p, sentAt: null } : p))
      );
      flush();
    }, RETRY_MS);
    return () => clearInterval(interval);
  }, [flush, setQueue]);

  const predicted = useMemo(() => {
    const done = new Set(acks);
    return pending
      .filter((p) => p.gameId === gameId && !done.has(p.id))
      .reduce((g, p) => predict(g, playerId, p.action), game);
  }, [pending, game, gameId, acks, playerId, predict]);

  const send = useCallback(
    (action: TableAction) => {
      const queue = queueRef.current;
      const last = queue[queue.length - 1];
      const merged = last?.gameId === gameId ? merge(last, action) : null;
      if (merged && "delta" in merged && merged.delta === 0) {
        setQueue(queue.slice(0, -1));
      } else if (merged) {
        setQueue([...queue.slice(0, -1), { ...last, action: merged }]);
      } else {
        setQueue([...queue, { id: newId(), gameId, action, sentAt: null }]);
      }
      flush();
    },
    [gameId, flush, setQueue]
  );

  return { game: predicted, send };
}
