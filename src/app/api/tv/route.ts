import { randomInt } from "node:crypto";
import { lt } from "drizzle-orm";
import { db } from "@/db";
import { tvRooms } from "@/db/schema";
import { TV_ROOM_TTL_MS, type TvState } from "@/lib/tv";

// Opens a TV room for a scoring device. Open to anyone, like the rest of
// the live-game sharing, because tournament guests score without signing in.
export async function POST() {
  await db.delete(tvRooms).where(lt(tvRooms.updatedAt, new Date(Date.now() - TV_ROOM_TTL_MS)));

  const state: TvState = { phase: "waiting" };
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = String(randomInt(100000, 1000000));
    const [room] = await db
      .insert(tvRooms)
      .values({ code, state })
      .onConflictDoNothing({ target: tvRooms.code })
      .returning({ id: tvRooms.id, code: tvRooms.code, hostKey: tvRooms.hostKey });
    if (room) return Response.json(room);
  }
  return Response.json({ error: "Try again" }, { status: 503 });
}
