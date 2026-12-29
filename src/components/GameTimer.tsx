"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format";

export default function GameTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <span className="justify-self-center text-sm font-semibold tabular-nums text-neutral-300 md:text-base">
      {formatDuration(now - startedAt)}
    </span>
  );
}
