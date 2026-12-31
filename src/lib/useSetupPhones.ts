import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ACKS_KEPT, type TableAction, type TableActionMessage } from "@/lib/table";
import type { SetupPlayer, TvRoom, TvSetup } from "@/lib/tv";
import { useTableHost, type PhoneSeats } from "@/lib/useTableHost";

// What the app hands table setup so phones can take part in it.
export type SetupPhones = {
  on: boolean;
  onChange: (on: boolean) => void;
  room: TvRoom | null;
  error: boolean;
  // Makes sure there's a room to join; also the retry after an error.
  prepareRoom: () => void;
  cursorRef: React.RefObject<number>;
  // What phones should see. Has to be the same function every time.
  onSetup: (setup: TvSetup | null) => void;
};

// The board's half of setting up the table from phones. `apply` does what
// a phone asked; if it returns a promise, that phone only hears "done" once
// it resolves, and asks again if it fails.
export function useSetupPhones(
  phones: SetupPhones,
  players: SetupPlayer[],
  apply: (playerId: string, action: TableAction) => Promise<unknown> | void
): PhoneSeats {
  const { on, room, onSetup } = phones;
  const [setupId] = useState(() => crypto.randomUUID());
  const [acks, setAcks] = useState<string[]>([]);
  const seenRef = useRef(new Set<string>());

  const prepareRef = useRef(phones.prepareRoom);
  useLayoutEffect(() => {
    prepareRef.current = phones.prepareRoom;
  });
  useEffect(() => {
    if (on) prepareRef.current();
  }, [on]);

  const seats = useTableHost({
    room,
    active: on,
    cursorRef: phones.cursorRef,
    // One full render per request, so each one sees what the last one did.
    apply: (message) => flushSync(() => receive(message)),
  });

  function receive({ id, playerId, gameId, action }: TableActionMessage) {
    if (gameId !== setupId || seenRef.current.has(id)) return;
    seenRef.current.add(id);
    const done = () => setAcks((prev) => [...prev, id].slice(-ACKS_KEPT));
    const result = apply(playerId, action);
    if (result) result.then(done, () => seenRef.current.delete(id));
    else done();
  }

  // Compared as text so a render that changed nothing isn't sent again.
  const wanted: TvSetup | null = on
    ? {
        phase: "setup",
        gameId: setupId,
        controllers: true,
        players,
        connected: players.filter((p) => seats[p.id]).map((p) => p.id),
        acks,
      }
    : null;
  const json = JSON.stringify(wanted);
  const setup = useMemo<TvSetup | null>(() => JSON.parse(json), [json]);
  useEffect(() => onSetup(setup), [setup, onSetup]);
  useEffect(() => () => onSetup(null), [onSetup]);

  return on ? seats : NO_SEATS;
}

const NO_SEATS: PhoneSeats = {};
