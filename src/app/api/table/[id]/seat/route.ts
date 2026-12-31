import { and, eq, gt } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { tableSeats, tvRooms } from "@/db/schema";
import { SEAT_CONNECTED_MS } from "@/lib/table";
import { TV_ROOM_TTL_MS, isUuid, type TvState } from "@/lib/tv";

// A phone picking which player it is. `takeOver` is needed when another
// phone is connected in that seat right now.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const playerId = body?.playerId;
  if (!isUuid(id) || !isUuid(playerId)) return Response.json({ error: "Bad request" }, { status: 400 });

  const [room] = await db
    .select({ state: tvRooms.state })
    .from(tvRooms)
    .where(and(eq(tvRooms.id, id), gt(tvRooms.updatedAt, new Date(Date.now() - TV_ROOM_TTL_MS))));
  const state = room?.state as TvState | undefined;
  if (!state || !("players" in state) || !state.controllers || !state.players.some((p) => p.id === playerId)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const seat = and(eq(tableSeats.roomId, id), eq(tableSeats.playerId, playerId));
  if (body.takeOver !== true) {
    const [taken] = await db
      .select({ playerId: tableSeats.playerId })
      .from(tableSeats)
      .where(and(seat, gt(tableSeats.lastSeenAt, new Date(Date.now() - SEAT_CONNECTED_MS))));
    if (taken) return Response.json({ error: "Taken" }, { status: 409 });
  }

  const seatKey = crypto.randomUUID();
  await db
    .insert(tableSeats)
    .values({ roomId: id, playerId, seatKey })
    .onConflictDoUpdate({
      target: [tableSeats.roomId, tableSeats.playerId],
      set: { seatKey, lastSeenAt: new Date() },
    });
  return Response.json({ seatKey });
}
