import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { getWrapped } from "@/lib/wrapped";
import { resolveWrappedViewer } from "@/lib/wrappedViewer";

export const dynamic = "force-dynamic";

const MANA_FILE: Record<string, string> = {
  W: "mana-white.png",
  U: "mana-blue.png",
  B: "mana-black.png",
  R: "mana-red.png",
  G: "mana-green.png",
};

// The renderer only ships a regular-weight font, so the bold weights come
// from bundled Inter files (read once, not per request).
const fontDir = join(process.cwd(), "src/app/wrapped/card/fonts");
const interRegular = readFile(join(fontDir, "inter-latin-400-normal.woff"));
const interExtraBold = readFile(join(fontDir, "inter-latin-800-normal.woff"));

// Scryfall's image CDN rejects requests without a User-Agent and Accept
// header (400), which is why the renderer's own image loading came back
// empty — fetch it here with proper headers and embed it directly.
async function embedImage(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "MTGGameTracker/1.0", Accept: "image/*" } });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "image/jpeg";
    const bytes = Buffer.from(await res.arrayBuffer());
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

// Story-sized (9:16) so it drops straight into Instagram/Messages stories.
// Rendered by Satori, which only understands flexbox — every element with
// more than one child sets display: flex, and absolute boxes use explicit
// edges (it doesn't support the `inset` shorthand).
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const { playerId, year } = await resolveWrappedViewer({ as: params.get("as"), year: params.get("year") });
  if (!playerId || !year) return new Response("Not available", { status: 404 });

  const data = await getWrapped(playerId, year);
  if (!data || data.gamesPlayed === 0) return new Response("Not available", { status: 404 });

  const origin = request.nextUrl.origin;
  const top = data.topCommanders[0] ?? null;
  const [art, regular, extraBold] = await Promise.all([embedImage(top?.artCropUrl ?? null), interRegular, interExtraBold]);
  const stats = [
    { label: "Games", value: String(data.gamesPlayed) },
    { label: "Wins", value: String(data.wins) },
    { label: "Win rate", value: `${Math.round(data.winRate * 100)}%` },
    { label: "Hours", value: (data.secondsPlayed / 3600).toFixed(1) },
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#0a0a0a",
          color: "white",
          fontFamily: "Inter",
        }}
      >
        <div style={{ position: "relative", display: "flex", width: 1080, height: 820 }}>
          {art ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={art} alt="" width={1080} height={820} style={{ objectFit: "cover" }} />
          ) : (
            <div style={{ display: "flex", width: 1080, height: 820, background: "linear-gradient(180deg, #a21caf, #3b0764)" }} />
          )}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: 1080,
              height: 820,
              display: "flex",
              flexDirection: "column",
              justifyContent: "flex-end",
              padding: "0 80px 36px",
              background: "linear-gradient(180deg, rgba(10,10,10,0.05) 0%, rgba(10,10,10,0.45) 55%, #0a0a0a 100%)",
            }}
          >
            <div style={{ display: "flex", fontSize: 34, fontWeight: 800, letterSpacing: 8, color: "#f0abfc" }}>
              {`MTG WRAPPED ${data.year}`}
            </div>
            <div style={{ display: "flex", fontSize: 120, fontWeight: 800, letterSpacing: -2, marginTop: 8 }}>
              {data.player.name}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "30px 80px 70px" }}>
          <div style={{ display: "flex", fontSize: 28, color: "rgba(255,255,255,0.55)", letterSpacing: 5 }}>
            TABLE PERSONALITY
          </div>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 800, color: "#f0abfc", marginTop: 6, letterSpacing: -1 }}>
            {data.personality.title}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", marginTop: 54 }}>
            {stats.map((s) => (
              <div key={s.label} style={{ display: "flex", flexDirection: "column", width: "50%", marginBottom: 40 }}>
                <div style={{ display: "flex", fontSize: 112, fontWeight: 800, lineHeight: 1, letterSpacing: -3 }}>
                  {s.value}
                </div>
                <div style={{ display: "flex", fontSize: 30, color: "rgba(255,255,255,0.55)", marginTop: 10 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {top && (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 6 }}>
              <div style={{ display: "flex", fontSize: 28, color: "rgba(255,255,255,0.55)", letterSpacing: 5 }}>
                TOP COMMANDER
              </div>
              <div style={{ display: "flex", fontSize: 52, fontWeight: 800, marginTop: 8 }}>{top.commander ?? top.deckName}</div>
            </div>
          )}

          {data.colors.length > 0 && (
            <div style={{ display: "flex", marginTop: 42 }}>
              {data.colors.map((c) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={c.color} src={`${origin}/${MANA_FILE[c.color]}`} alt="" width={84} height={84} style={{ marginRight: 20 }} />
              ))}
            </div>
          )}

          <div style={{ display: "flex", marginTop: "auto", fontSize: 28, color: "rgba(255,255,255,0.4)" }}>
            {`MTG Game Tracker · ${data.periodLabel}`}
          </div>
        </div>
      </div>
    ),
    {
      width: 1080,
      height: 1920,
      fonts: [
        { name: "Inter", data: regular, weight: 400, style: "normal" },
        { name: "Inter", data: extraBold, weight: 800, style: "normal" },
      ],
    }
  );
}
