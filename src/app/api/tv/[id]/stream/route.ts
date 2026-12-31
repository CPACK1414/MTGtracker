import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { tvRooms } from "@/db/schema";
import { streamUrl } from "@/lib/realtime";
import { isUuid } from "@/lib/tv";

// Hands out a listen-only realtime address: the score for anyone holding
// the room link, or the phones' actions for the board itself.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const hostKey = request.headers.get("x-host-key");
  if (!isUuid(id) || (hostKey !== null && !isUuid(hostKey))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const [room] = await db
    .select({ id: tvRooms.id })
    .from(tvRooms)
    .where(hostKey ? and(eq(tvRooms.id, id), eq(tvRooms.hostKey, hostKey)) : eq(tvRooms.id, id));
  if (!room) return Response.json({ error: "Not found" }, { status: 404 });

  const url = hostKey ? streamUrl(id, "actions", `board-${id}`) : streamUrl(id, "state", `viewer-${id}`);
  return Response.json({ url }, { headers: { "Cache-Control": "no-store" } });
}
