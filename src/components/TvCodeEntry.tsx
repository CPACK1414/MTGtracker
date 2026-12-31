"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const CODE_LENGTH = 6;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0"];

// Big on-screen keys because a TV remote usually has arrows and OK but no
// easy way to type. A real keyboard works too.
export default function TvCodeEntry({ path = "/tv", hint }: { path?: "/tv" | "/join"; hint: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"idle" | "checking" | "notFound" | "failed">("idle");

  async function update(next: string) {
    const digits = next.replace(/\D/g, "").slice(0, CODE_LENGTH);
    setCode(digits);
    setStatus("idle");
    if (digits.length < CODE_LENGTH) return;

    setStatus("checking");
    try {
      const res = await fetch(`/api/tv/lookup?code=${digits}`);
      if (res.ok) {
        const { id } = await res.json();
        router.replace(`${path}/${id}`);
        return;
      }
      setStatus(res.status === 404 ? "notFound" : "failed");
    } catch {
      setStatus("failed");
    }
    setCode("");
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[3vmin] overflow-y-auto bg-neutral-950 p-6 text-center">
      <h1 className="text-[5vmin] font-black text-white">Enter the code from the game</h1>
      <input
        value={code}
        onChange={(e) => update(e.target.value)}
        disabled={status === "checking"}
        inputMode="numeric"
        autoComplete="off"
        aria-label="6-digit code"
        placeholder="••••••"
        className="w-[60vmin] rounded-3xl bg-neutral-900 py-[2vmin] text-center text-[9vmin] font-black tabular-nums tracking-[0.2em] text-white outline-none placeholder:text-neutral-700 focus:ring-4 focus:ring-emerald-500"
      />
      <p className="h-[4vmin] text-[2.8vmin] text-neutral-400" role="status">
        {status === "checking" && "Connecting…"}
        {status === "notFound" && "That code didn't match a game. Check it and try again."}
        {status === "failed" && "Couldn't connect. Check the internet and try again."}
        {status === "idle" && hint}
      </p>
      <div className="grid w-[60vmin] grid-cols-3 gap-[1.5vmin]">
        {KEYS.map((key) => (
          <button
            key={key}
            disabled={status === "checking"}
            onClick={() => update(key === "⌫" ? code.slice(0, -1) : code + key)}
            aria-label={key === "⌫" ? "Delete" : key}
            className="rounded-2xl bg-neutral-800 py-[1.8vmin] text-[5vmin] font-bold text-white outline-none focus-visible:ring-4 focus-visible:ring-emerald-500 active:scale-95"
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  );
}
