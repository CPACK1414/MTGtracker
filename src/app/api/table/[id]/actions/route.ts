import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { tableActions, tableSeats, tvRooms } from "@/db/schema";
import { publish } from "@/lib/realtime";
import { parseTableAction, type TableAction, type TableActionMessage, type TableHostPoll } from "@/lib/table";
import { isUuid } from "@/lib/tv";

const MAX_BATCH = 50;
const PAGE_SIZE = 200;
const NO_STORE = { "Cache-Control": "no-store" };

// A phone sending its taps. The seat key decides whose life changes, so a
// phone can only ever act for the seat it claimed.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: roomId } = await params;
  const body = await request.json().catch(() => null);
  if (!isUuid(roomId) || !isUuid(body?.seatKey) || !Array.isArray(body.actions)) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }

  const sent: { id: string; gameId: string; action: TableAction }[] = [];
  for (const item of body.actions.slice(0, MAX_BATCH)) {
    const action = parseTableAction(item?.action);
    if (!action || !isUuid(item.gameId) || typeof item.id !== "string" || !/^[\w-]{8,40}$/.test(item.id)) {
      return Response.json({ error: "Bad request" }, { status: 400 });
    }
    if (sent.some((s) => s.id === item.id)) continue;
    sent.push({ id: item.id, gameId: item.gameId, action });
  }

  const [seat] = await db
    .update(tableSeats)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(tableSeats.roomId, roomId), eq(tableSeats.seatKey, body.seatKey)))
    .returning({ playerId: tableSeats.playerId });
  if (!seat) return Response.json({ error: "Seat lost" }, { status: 403 });
  if (sent.length === 0) return Response.json({ ok: true });

  const messages: TableActionMessage[] = sent.map((s) => ({ ...s, playerId: seat.playerId }));
  await Promise.all([
    db
      .insert(tableActions)
      .values(messages.map((m) => ({ ...m, roomId })))
      // A resend means the board may have missed it, so move it to the end
      // of the line where the board will see it again.
      .onConflictDoUpdate({
        target: [tableActions.roomId, tableActions.id],
        set: { seq: sql`excluded.seq` },
        setWhere: eq(tableActions.playerId, seat.playerId),
      }),
    publish(roomId, "actions", messages),
  ]);
  return Response.json({ ok: true });
}

// The board collecting taps it hasn't seen, plus who's connected.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: roomId } = await params;
  const hostKey = request.headers.get("x-host-key");
  const after = Number(request.nextUrl.searchParams.get("after") ?? 0);
  if (!isUuid(roomId) || !isUuid(hostKey) || !Number.isInteger(after)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const [room] = await db
    .select({ id: tvRooms.id })
    .from(tvRooms)
    .where(and(eq(tvRooms.id, roomId), eq(tvRooms.hostKey, hostKey)));
  if (!room) return Response.json({ error: "Not found" }, { status: 404 });

  const [actions, seats] = await Promise.all([
    db
      .select()
      .from(tableActions)
      .where(and(eq(tableActions.roomId, roomId), gt(tableActions.seq, after)))
      .orderBy(asc(tableActions.seq))
      .limit(PAGE_SIZE),
    db
      .select({ playerId: tableSeats.playerId, lastSeenAt: tableSeats.lastSeenAt })
      .from(tableSeats)
      .where(eq(tableSeats.roomId, roomId)),
  ]);

  const result: TableHostPoll = {
    actions: actions.map((a) => ({
      id: a.id,
      seq: a.seq,
      playerId: a.playerId,
      gameId: a.gameId,
      action: a.action as TableAction,
    })),
    more: actions.length === PAGE_SIZE,
    seats: seats.map((s) => ({ playerId: s.playerId, ageMs: Date.now() - s.lastSeenAt.getTime() })),
  };
  return Response.json(result, { headers: NO_STORE });
}
