import { and, eq, gt } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { tableSeats, tvRooms } from "@/db/schema";
import { publish } from "@/lib/realtime";
import { TV_ROOM_TTL_MS, isUuid, type TvPoll, type TvState } from "@/lib/tv";

// Table setup includes everyone's deck list.
const MAX_BODY_CHARS = 60_000;
const PHASES = ["playing", "paused", "finished", "waiting", "setup", "ended"];
const NO_STORE = { "Cache-Control": "no-store" };

const notFound = () => Response.json({ error: "Not found" }, { status: 404, headers: NO_STORE });

// Polled by TVs and controller phones. `v` is the version they already
// have, so most polls come back nearly empty. A phone sends its seat key
// along, which doubles as its "still here".
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return notFound();
  const seatKey = request.headers.get("x-seat-key");

  const [[room], seats] = await Promise.all([
    db
      .select({ state: tvRooms.state, updatedAt: tvRooms.updatedAt })
      .from(tvRooms)
      .where(and(eq(tvRooms.id, id), gt(tvRooms.updatedAt, new Date(Date.now() - TV_ROOM_TTL_MS)))),
    isUuid(seatKey)
      ? db
          .update(tableSeats)
          .set({ lastSeenAt: new Date() })
          .where(and(eq(tableSeats.roomId, id), eq(tableSeats.seatKey, seatKey)))
          .returning({ playerId: tableSeats.playerId })
      : null,
  ]);
  if (!room) return notFound();

  const version = room.updatedAt.getTime();
  const ageMs = Math.max(0, Date.now() - version);
  const body: TvPoll = {
    version,
    ageMs,
    ...(seats?.length === 0 ? { seatLost: true as const } : {}),
    ...(request.nextUrl.searchParams.get("v") === String(version)
      ? { unchanged: true as const }
      : { state: room.state as TvState }),
  };
  return Response.json(body, { headers: NO_STORE });
}

// Pushed by the scoring device. Needs the room's hostKey, which the view
// link and code never reveal.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const raw = await request.text();
  if (!isUuid(id) || raw.length > MAX_BODY_CHARS) return notFound();

  let body: { hostKey?: unknown; state?: TvState };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  if (!isUuid(body?.hostKey) || !body.state || !PHASES.includes(body.state.phase)) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }

  const updatedAt = new Date();
  const updated = await db
    .update(tvRooms)
    .set({ state: body.state, updatedAt })
    .where(and(eq(tvRooms.id, id), eq(tvRooms.hostKey, body.hostKey)))
    .returning({ id: tvRooms.id });
  if (updated.length === 0) return notFound();
  await publish(id, "state", { version: updatedAt.getTime(), state: body.state });
  return Response.json({ ok: true });
}
