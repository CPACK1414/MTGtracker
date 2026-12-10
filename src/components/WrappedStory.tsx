"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WrappedData } from "@/lib/wrapped";
import { formatHoursMinutes, ordinal } from "@/lib/format";
import ManaCycle from "@/components/ManaCycle";

const CARD_MS = 6500;

const MANA_ICON: Record<string, string> = {
  W: "/mana-white.png",
  U: "/mana-blue.png",
  B: "/mana-black.png",
  R: "/mana-red.png",
  G: "/mana-green.png",
};

function formatClock(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

function rankLine(rank: { rank: number; of: number }, what: string): string {
  if (rank.rank === 1) return `#1 in ${what} — nobody topped you.`;
  return `${ordinal(rank.rank)} in ${what} out of ${rank.of} players.`;
}

function CountUp({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const duration = 1400;
    function tick(now: number) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(value * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <>
      {display.toFixed(decimals)}
      {suffix}
    </>
  );
}

type Card = { key: string; bg: string; art?: string | null; body: ReactNode };

function Kicker({ children }: { children: ReactNode }) {
  return <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/70">{children}</p>;
}

function Big({ children }: { children: ReactNode }) {
  return <p className="text-7xl font-black leading-none tracking-tight text-white tabular-nums">{children}</p>;
}

function buildCards(data: WrappedData): Card[] {
  const first = data.player.name;
  const top = data.topCommanders[0] ?? null;
  const hours = data.secondsPlayed / 3600;
  const cards: Card[] = [];

  cards.push({
    key: "intro",
    bg: "bg-linear-to-b from-fuchsia-700 via-purple-900 to-neutral-950",
    body: (
      <div className="flex flex-col items-center gap-8 text-center">
        <ManaCycle />
        <div className="flex flex-col gap-3">
          <Kicker>MTG Wrapped {data.year}</Kicker>
          <h1 className="text-4xl font-black text-white">{first}, this was your year at the table.</h1>
          <p className="text-sm text-white/60">{data.periodLabel}</p>
        </div>
      </div>
    ),
  });

  cards.push({
    key: "games",
    bg: "bg-linear-to-b from-emerald-600 to-teal-950",
    body: (
      <div className="flex flex-col gap-5">
        <Kicker>You sat down for</Kicker>
        <Big>
          <CountUp value={data.gamesPlayed} />
        </Big>
        <p className="text-3xl font-bold text-white">games</p>
        <p className="text-lg text-white/80">
          That&apos;s <span className="font-bold text-white">{hours.toFixed(1)} hours</span> at the table.
        </p>
        <p className="text-base text-white/70">{rankLine(data.gamesRank, "games played")}</p>
      </div>
    ),
  });

  const maxPlacement = Math.max(1, ...data.placements.map((p) => p.count));
  cards.push({
    key: "wins",
    bg: "bg-linear-to-b from-amber-500 to-orange-950",
    body: (
      <div className="flex flex-col gap-5">
        <Kicker>You won</Kicker>
        <Big>
          <CountUp value={data.wins} />
        </Big>
        <p className="text-3xl font-bold text-white">
          {data.wins === 1 ? "game" : "games"} · {Math.round(data.winRate * 100)}%
        </p>
        <div className="flex flex-col gap-2">
          {data.placements.map((p) => (
            <div key={p.place} className="flex items-center gap-3">
              <span className="w-10 text-sm font-bold text-white/80">{ordinal(p.place)}</span>
              <div className="h-4 flex-1 overflow-hidden rounded-full bg-black/25">
                <div
                  className="h-full rounded-full bg-white/85"
                  style={{ width: `${(p.count / maxPlacement) * 100}%` }}
                />
              </div>
              <span className="w-8 text-right text-sm font-bold text-white tabular-nums">{p.count}</span>
            </div>
          ))}
        </div>
        <p className="text-base text-white/75">{rankLine(data.winsRank, "wins")}</p>
      </div>
    ),
  });

  if (top) {
    cards.push({
      key: "top-commander",
      bg: "bg-neutral-950",
      art: top.artCropUrl,
      body: (
        <div className="flex flex-col gap-4">
          <Kicker>Your #1 commander</Kicker>
          <h2 className="text-5xl font-black leading-tight text-white">{top.commander ?? top.deckName}</h2>
          <p className="text-xl text-white/85">
            Played <span className="font-bold text-white">{top.games}</span> times ·{" "}
            <span className="font-bold text-white">{top.wins}</span> {top.wins === 1 ? "win" : "wins"}
          </p>
        </div>
      ),
    });
  }

  if (!data.short && data.topCommanders.length >= 2) {
    cards.push({
      key: "top-five",
      bg: "bg-linear-to-b from-sky-700 to-indigo-950",
      body: (
        <div className="flex flex-col gap-5">
          <Kicker>Your top commanders</Kicker>
          <ol className="flex flex-col gap-3">
            {data.topCommanders.map((c, i) => (
              <li key={c.deckId} className="flex items-center gap-3">
                <span className="w-6 text-2xl font-black text-white/60">{i + 1}</span>
                {c.artCropUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.artCropUrl} alt="" className="h-12 w-16 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="h-12 w-16 shrink-0 rounded-lg bg-white/10" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-bold text-white">{c.commander ?? c.deckName}</span>
                  <span className="block text-sm text-white/70">
                    {c.games} games · {c.wins} wins
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ),
    });
  }

  if (!data.short && data.colors.length > 0) {
    const maxColor = data.colors[0].games;
    cards.push({
      key: "colors",
      bg: "bg-linear-to-b from-neutral-800 to-neutral-950",
      body: (
        <div className="flex flex-col items-center gap-8 text-center">
          <Kicker>Your colors</Kicker>
          <div className="flex items-end justify-center gap-4">
            {data.colors.map((c) => {
              const size = 44 + (c.games / maxColor) * 64;
              return (
                <div key={c.color} className="flex flex-col items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={MANA_ICON[c.color]} alt={c.color} style={{ width: size, height: size }} />
                  <span className="text-sm font-bold text-white/80">{c.games}</span>
                </div>
              );
            })}
          </div>
          {data.identityLabel && (
            <h2 className="text-4xl font-black text-white">You&apos;re a {data.identityLabel}.</h2>
          )}
        </div>
      ),
    });
  }

  if (!data.short && (data.commanderDamageDealt > 0 || data.nemesis)) {
    cards.push({
      key: "damage",
      bg: "bg-linear-to-b from-red-700 to-rose-950",
      body: (
        <div className="flex flex-col gap-6">
          <Kicker>Commander damage</Kicker>
          <div>
            <Big>
              <CountUp value={data.commanderDamageDealt} />
            </Big>
            <p className="mt-2 text-xl text-white/85">dealt this year</p>
          </div>
          {data.favoriteTarget && (
            <p className="text-lg text-white/85">
              Your favorite target: <span className="font-bold text-white">{data.favoriteTarget.player.name}</span>{" "}
              ({data.favoriteTarget.damage})
            </p>
          )}
          {data.nemesis && (
            <p className="text-lg text-white/85">
              Your nemesis: <span className="font-bold text-white">{data.nemesis.player.name}</span> hit you for{" "}
              <span className="font-bold text-white">{data.nemesis.damage}</span>
            </p>
          )}
        </div>
      ),
    });
  }

  if (!data.short && data.rival) {
    const r = data.rival;
    cards.push({
      key: "rival",
      bg: "bg-linear-to-b from-indigo-600 to-violet-950",
      body: (
        <div className="flex flex-col gap-6">
          <Kicker>Your rival</Kicker>
          <h2 className="text-6xl font-black text-white">{r.player.name}</h2>
          <p className="text-lg text-white/80">{r.games} games across the table from each other.</p>
          <div className="flex items-center justify-around rounded-3xl bg-black/25 px-4 py-5">
            <div className="text-center">
              <p className="text-5xl font-black text-white tabular-nums">{r.myWins}</p>
              <p className="text-sm text-white/70">You</p>
            </div>
            <p className="text-2xl font-bold text-white/50">vs</p>
            <div className="text-center">
              <p className="text-5xl font-black text-white tabular-nums">{r.theirWins}</p>
              <p className="text-sm text-white/70">{r.player.name}</p>
            </div>
          </div>
        </div>
      ),
    });
  }

  if (!data.short && data.turns) {
    const t = data.turns;
    cards.push({
      key: "turns",
      bg: "bg-linear-to-b from-cyan-600 to-blue-950",
      body: (
        <div className="flex flex-col gap-5">
          <Kicker>Your average turn</Kicker>
          <Big>{formatClock(t.avgSeconds)}</Big>
          <p className="text-lg text-white/85">
            {t.speedRank.rank === 1
              ? "The fastest at the table."
              : t.speedRank.rank === t.speedRank.of
              ? "The slowest at the table. Worth it, probably."
              : `${ordinal(t.speedRank.rank)} fastest of ${t.speedRank.of}.`}
          </p>
          <p className="text-lg text-white/85">
            Your longest turn: <span className="font-bold text-white">{formatClock(t.longestSeconds)}</span>.
            The table remembers.
          </p>
        </div>
      ),
    });
  }

  if (!data.short && data.deaths.length > 0) {
    cards.push({
      key: "deaths",
      bg: "bg-linear-to-b from-zinc-700 to-zinc-950",
      body: (
        <div className="flex flex-col gap-5">
          <Kicker>How you went down</Kicker>
          <ul className="flex flex-col gap-3">
            {data.deaths.map((d) => (
              <li key={d.reason} className="flex items-baseline justify-between gap-4">
                <span className="text-2xl font-bold text-white">{d.reason}</span>
                <span className="text-3xl font-black text-white/80 tabular-nums">{d.count}</span>
              </li>
            ))}
          </ul>
          {data.scoops > 0 && (
            <p className="text-base text-white/70">
              You scooped {data.scoops} {data.scoops === 1 ? "time" : "times"}. No judgment.
            </p>
          )}
        </div>
      ),
    });
  }

  if (!data.short && data.closestCall) {
    cards.push({
      key: "closest-call",
      bg: "bg-linear-to-b from-lime-600 to-green-950",
      body: (
        <div className="flex flex-col gap-5">
          <Kicker>Your closest call</Kicker>
          <Big>{data.closestCall.minLife}</Big>
          <p className="text-2xl font-bold text-white">life left on {data.closestCall.dateLabel}…</p>
          <p className="text-xl text-white/85">…and you still won.</p>
        </div>
      ),
    });
  }

  if (!data.short) {
    const records: { label: string; value: string }[] = [];
    if (data.longestGame) records.push({ label: "Longest game", value: `${formatHoursMinutes(data.longestGame.seconds)} on ${data.longestGame.dateLabel}` });
    if (data.busiestNight && data.busiestNight.games > 1)
      records.push({ label: "Biggest night", value: `${data.busiestNight.games} games on ${data.busiestNight.dateLabel}` });
    if (data.favoriteMonth) records.push({ label: "Busiest month", value: `${data.favoriteMonth.monthLabel} (${data.favoriteMonth.games} games)` });
    if (data.firstPlayer.gamesFirst > 0)
      records.push({ label: "Going first", value: `${data.firstPlayer.winsFirst} wins in ${data.firstPlayer.gamesFirst} games` });
    if (records.length > 0) {
      cards.push({
        key: "records",
        bg: "bg-linear-to-b from-pink-600 to-fuchsia-950",
        body: (
          <div className="flex flex-col gap-5">
            <Kicker>Your records</Kicker>
            <ul className="flex flex-col gap-4">
              {records.map((r) => (
                <li key={r.label}>
                  <p className="text-sm font-semibold uppercase tracking-wide text-white/60">{r.label}</p>
                  <p className="text-2xl font-bold text-white">{r.value}</p>
                </li>
              ))}
            </ul>
          </div>
        ),
      });
    }
  }

  if (data.tournaments.played > 0) {
    cards.push({
      key: "tournaments",
      bg: "bg-linear-to-b from-yellow-500 to-amber-950",
      body: (
        <div className="flex flex-col gap-5">
          <Kicker>Tournaments</Kicker>
          <Big>{data.tournaments.played}</Big>
          <p className="text-2xl font-bold text-white">
            {data.tournaments.played === 1 ? "tournament" : "tournaments"} entered
          </p>
          <p className="text-xl text-white/85">
            {data.tournaments.won > 0
              ? `and ${data.tournaments.won} ${data.tournaments.won === 1 ? "title" : "titles"} won. 🏆`
              : "The trophy's still out there."}
          </p>
        </div>
      ),
    });
  }

  cards.push({
    key: "personality",
    bg: "bg-linear-to-b from-violet-600 via-fuchsia-700 to-rose-900",
    body: (
      <div className="flex flex-col gap-6 text-center">
        <Kicker>Your table personality</Kicker>
        <h2 className="text-5xl font-black leading-tight text-white">{data.personality.title}</h2>
        <p className="text-xl text-white/85">{data.personality.blurb}</p>
      </div>
    ),
  });

  const t = data.table;
  cards.push({
    key: "table",
    bg: "bg-neutral-950",
    art: t.topCommander?.artCropUrl,
    body: (
      <div className="flex flex-col gap-5">
        <Kicker>The table&apos;s year</Kicker>
        <p className="text-4xl font-black text-white">
          {t.totalGames} games · {Math.round(t.totalSeconds / 3600)} hours · {t.players} players
        </p>
        {t.topCommander && (
          <p className="text-lg text-white/85">
            Most-played commander: <span className="font-bold text-white">{t.topCommander.name}</span> ({t.topCommander.games}{" "}
            games)
          </p>
        )}
        {t.mostWins && (
          <p className="text-lg text-white/85">
            Most wins: <span className="font-bold text-white">{t.mostWins.player.name}</span> ({t.mostWins.wins})
          </p>
        )}
      </div>
    ),
  });

  return cards;
}

function SummaryCard({ data, cardQuery }: { data: WrappedData; cardQuery: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const fileName = `mtg-wrapped-${data.year}.png`;

  // Fetched up front so a Share tap can hand the file to the share sheet
  // immediately — iOS refuses navigator.share if it isn't called promptly
  // after the tap (an await on a network request first would break it).
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    fetch(`/wrapped/card${cardQuery ? `?${cardQuery}` : ""}`)
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        setFile(new File([blob], fileName, { type: "image/png" }));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [cardQuery, fileName]);

  function download() {
    if (!previewUrl) return;
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = fileName;
    a.click();
  }

  async function share() {
    if (!file) return;
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `My MTG Wrapped ${data.year}` });
      } catch {
        // Closing the share sheet rejects — not an error worth surfacing.
      }
      return;
    }
    download();
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-5" onClick={(e) => e.stopPropagation()}>
      <div className="flex aspect-[9/16] h-[58vh] max-h-[560px] items-center justify-center overflow-hidden rounded-2xl bg-white/5 shadow-2xl">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt="Your MTG Wrapped summary card" className="h-full w-full object-cover" />
        ) : (
          <p className="px-6 text-center text-sm text-white/60">{failed ? "Couldn't make your card." : "Making your card…"}</p>
        )}
      </div>
      <div className="flex w-full max-w-xs gap-3">
        <button
          onClick={share}
          disabled={!file}
          className="flex-1 rounded-2xl bg-white px-5 py-4 text-base font-bold text-neutral-900 active:scale-95 disabled:opacity-40"
        >
          Share
        </button>
        <button
          onClick={download}
          disabled={!previewUrl}
          className="flex-1 rounded-2xl bg-white/15 px-5 py-4 text-base font-bold text-white active:scale-95 disabled:opacity-40"
        >
          Download
        </button>
      </div>
      <Link href="/" className="text-sm font-semibold text-white/60 underline">
        Back to the app
      </Link>
    </div>
  );
}

export default function WrappedStory({ data, cardQuery }: { data: WrappedData; cardQuery: string }) {
  const [cards] = useState(() => buildCards(data));
  const total = cards.length + 1; // + the summary card
  const [index, setIndex] = useState(0);
  const onSummary = index === cards.length;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (onSummary) return;
    timer.current = setTimeout(() => setIndex((i) => Math.min(i + 1, cards.length)), CARD_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [index, onSummary, cards.length]);

  function handleTap(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const isBack = e.clientX - rect.left < rect.width * 0.3;
    setIndex((i) => (isBack ? Math.max(0, i - 1) : Math.min(cards.length, i + 1)));
  }

  const card = onSummary ? null : cards[index];

  return (
    <div
      className={`relative flex flex-1 flex-col overflow-hidden ${card ? card.bg : "bg-neutral-950"}`}
      onClick={handleTap}
    >
      {card?.art && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={card.key} src={card.art} alt="" className="wrapped-art absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-b from-black/30 via-black/50 to-black/90" />
        </>
      )}

      <div className="relative z-10 flex gap-1 px-3 pt-4">
        {Array.from({ length: total }).map((_, i) => (
          <div key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
            <div
              key={i === index ? `active-${index}` : i}
              className={`h-full bg-white ${i === index && !onSummary ? "wrapped-progress" : ""}`}
              style={{
                width: i < index || (i === index && onSummary) ? "100%" : i === index ? undefined : "0%",
                animationDuration: `${CARD_MS}ms`,
              }}
            />
          </div>
        ))}
      </div>

      <div className="relative z-10 flex justify-end px-4 pt-3">
        <Link
          href="/"
          onClick={(e) => e.stopPropagation()}
          aria-label="Close"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-black/30 text-lg font-bold text-white"
        >
          ✕
        </Link>
      </div>

      <div key={card?.key ?? "summary"} className="wrapped-card relative z-10 flex flex-1 flex-col justify-center px-7 pb-16">
        {card ? card.body : <SummaryCard data={data} cardQuery={cardQuery} />}
      </div>
    </div>
  );
}
