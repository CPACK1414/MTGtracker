import { NextRequest, NextResponse } from "next/server";
import { sendWrappedEmails } from "@/lib/wrappedEmail";
import { currentWrappedYear } from "@/lib/wrappedSeason";

// Runs from the Dec 1, 9am Mountain cron. Outside December it does nothing,
// and each player is only ever emailed once per year, so a stray or
// repeated call is harmless.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const year = currentWrappedYear();
  if (!year) return NextResponse.json({ skipped: "Wrapped only sends in December." });

  const result = await sendWrappedEmails(year);
  return NextResponse.json({ year, ...result });
}
