import { and, eq, gt } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { tvRooms } from "@/db/schema";
import { TV_ROOM_TTL_MS } from "@/lib/tv";

// Turns the 6-digit code typed on a TV into that room's id.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code") ?? "";
  if (!/^\d{6}$/.test(code)) return Response.json({ error: "Not found" }, { status: 404 });

  const [room] = await db
    .select({ id: tvRooms.id })
    .from(tvRooms)
    .where(and(eq(tvRooms.code, code), gt(tvRooms.updatedAt, new Date(Date.now() - TV_ROOM_TTL_MS))));
  if (!room) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(room, { headers: { "Cache-Control": "no-store" } });
}
