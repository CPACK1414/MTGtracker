import { auth } from "@/auth";
import { findPlayerByEmail } from "@/lib/wrapped";
import { currentWrappedYear, FIRST_WRAPPED_YEAR } from "@/lib/wrappedSeason";

const isDev = process.env.NODE_ENV !== "production";

export type WrappedViewer = { playerId: string | null; year: number | null };

// Everyone sees only their own Wrapped: the signed-in Google account's email
// is matched to a player. Locally (never in production) `?as=<playerId>` and
// `?year=` stand in for a real sign-in and for it being December, so the
// feature can be tested without Google OAuth or waiting for the calendar.
export async function resolveWrappedViewer(params: {
  as?: string | null;
  year?: string | null;
}): Promise<WrappedViewer> {
  const year = (isDev && params.year ? Number(params.year) : null) ?? currentWrappedYear();
  const validYear = year && year >= FIRST_WRAPPED_YEAR ? year : null;

  if (isDev && params.as) return { playerId: params.as, year: validYear };

  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { playerId: null, year: validYear };
  const player = await findPlayerByEmail(email);
  return { playerId: player?.id ?? null, year: validYear };
}
