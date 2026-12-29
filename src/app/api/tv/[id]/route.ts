import { and, eq, gt } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { tvRooms } from "@/db/schema";
import { TV_ROOM_TTL_MS, isUuid, type TvPoll, type TvState } from "@/lib/tv";

const MAX_BODY_CHARS = 20_000;
const PHASES = ["playing", "paused", "finished", "waiting", "ended"];
const NO_STORE = { "Cache-Control": "no-store" };

const notFound = () => Response.json({ error: "Not found" }, { status: 404, headers: NO_STORE });

// Polled by the TV every second or two. `v` is the version it already has,
// so most polls come back nearly empty.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return notFound();

  const [room] = await db
    .select({ state: tvRooms.state, updatedAt: tvRooms.updatedAt })
    .from(tvRooms)
    .where(and(eq(tvRooms.id, id), gt(tvRooms.updatedAt, new Date(Date.now() - TV_ROOM_TTL_MS))));
  if (!room) return notFound();

  const version = room.updatedAt.getTime();
  const ageMs = Math.max(0, Date.now() - version);
  const body: TvPoll =
    request.nextUrl.searchParams.get("v") === String(version)
      ? { version, ageMs, unchanged: true }
      : { version, ageMs, state: room.state as TvState };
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

  const updated = await db
    .update(tvRooms)
    .set({ state: body.state, updatedAt: new Date() })
    .where(and(eq(tvRooms.id, id), eq(tvRooms.hostKey, body.hostKey)))
    .returning({ id: tvRooms.id });
  return updated.length > 0 ? Response.json({ ok: true }) : notFound();
}
