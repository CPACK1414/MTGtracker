"use client";

import { useState } from "react";
import QrCode from "@/components/QrCode";
import { formatTvCode, type TvRoom } from "@/lib/tv";

export default function ShowOnTvModal({
  room,
  error,
  onRetry,
  onStop,
  onClose,
}: {
  room: TvRoom | null;
  error: boolean;
  onRetry: () => void;
  // Null while phones are using the same connection.
  onStop: (() => void) | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const origin = window.location.origin;
  const url = room ? `${origin}/tv/${room.id}` : "";

  async function sendLink() {
    if (navigator.share) {
      // Rejects when the share sheet is dismissed, which isn't an error.
      await navigator.share({ title: "MTG live scoreboard", url }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard blocked — the QR code and the short code still work.
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Show on TV"
        className="flex max-h-full w-full max-w-sm flex-col gap-4 overflow-y-auto rounded-3xl bg-neutral-900 p-5 landscape:max-w-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-bold text-white">📺 Show on TV</h2>

        {room ? (
          <div className="flex flex-col items-center gap-4 landscape:flex-row landscape:items-start">
            <QrCode value={url} className="w-52 shrink-0 rounded-2xl" />
            <div className="flex w-full min-w-0 flex-col gap-3 text-sm text-neutral-300">
              <p>
                <span className="font-bold text-white">Casting from a phone or laptop:</span> scan
                the code with a friend&apos;s phone, then cast or mirror that screen to the TV. Keep
                scoring here.
              </p>
              <p>
                <span className="font-bold text-white">TV with a web browser:</span> go to{" "}
                <span className="break-all font-semibold text-emerald-400">
                  {window.location.host}/tv
                </span>{" "}
                and enter
              </p>
              <p className="text-center text-4xl font-black tabular-nums tracking-wider text-white">
                {formatTvCode(room.code)}
              </p>
              <button
                onClick={sendLink}
                className="rounded-2xl bg-neutral-800 py-3 font-semibold text-emerald-400 active:scale-95"
              >
                {copied ? "Link copied" : "Send the link instead"}
              </button>
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-neutral-300">
              Couldn&apos;t set up the TV scoreboard. Check your connection and try again.
            </p>
            <button
              onClick={onRetry}
              className="rounded-2xl bg-neutral-800 py-3 font-semibold text-emerald-400 active:scale-95"
            >
              Try again
            </button>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-neutral-400">Setting up…</p>
        )}

        <button
          onClick={onClose}
          className="rounded-2xl bg-emerald-500 py-4 font-bold text-white active:scale-95"
        >
          Back to the game
        </button>
        {room && onStop && (
          <button onClick={onStop} className="text-sm font-semibold text-red-400/80 active:scale-95">
            Stop showing on TV
          </button>
        )}
      </div>
    </div>
  );
}
