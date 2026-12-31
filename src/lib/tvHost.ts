import { TV_ROOM_TTL_MS, type TvRoom, type TvState } from "@/lib/tv";

const STORAGE_KEY = "mtg-tracker:tv-room:v1";
const PHONES_KEY = "mtg-tracker:phones:v1";
const RETRY_MS = 3000;

// Whether new games offer everyone's phones. On until someone at this device
// picks "One device", then whatever they picked last.
export function loadPhonesWanted(): boolean {
  try {
    return window.localStorage.getItem(PHONES_KEY) !== "off";
  } catch {
    return true;
  }
}

export function storePhonesWanted(on: boolean) {
  try {
    window.localStorage.setItem(PHONES_KEY, on ? "on" : "off");
  } catch {
    // Only means being asked again next time.
  }
}

export function isTvRoomFresh(room: TvRoom): boolean {
  return Date.now() - room.createdAt < TV_ROOM_TTL_MS;
}

export function loadTvRoom(): TvRoom | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const room = JSON.parse(raw) as TvRoom;
    return room?.id && room.hostKey && isTvRoomFresh(room) ? room : null;
  } catch {
    return null;
  }
}

export function storeTvRoom(room: TvRoom | null) {
  try {
    if (room) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(room));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Without storage the TV still works until this page is refreshed.
  }
}

export async function createTvRoom(forTv: boolean): Promise<TvRoom> {
  const res = await fetch("/api/tv", { method: "POST" });
  if (!res.ok) throw new Error("Couldn't start the TV scoreboard.");
  const room: TvRoom = { ...(await res.json()), createdAt: Date.now(), forTv };
  storeTvRoom(room);
  return room;
}

export function forgetTvRoom() {
  storeTvRoom(null);
}

// Only one request is ever in flight, and only the newest state waits
// behind it. Holding down a life button changes the score many times a
// second; sending each one in turn would leave the TV trailing behind.
type Job = { room: TvRoom; state: TvState; capturedAt: number };
let queued: Job | null = null;
let sending = false;

export function sendToTv(room: TvRoom, state: TvState) {
  queued = { room, state, capturedAt: Date.now() };
  void pump();
}

async function pump() {
  if (sending) return;
  sending = true;
  while (queued) {
    const job: Job = queued;
    queued = null;
    try {
      const res = await fetch(`/api/tv/${job.room.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostKey: job.room.hostKey, state: withDelay(job) }),
      });
      if (res.status >= 500) throw new Error("server error");
    } catch {
      // Spotty Wi-Fi: try again shortly, unless something newer came in.
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      queued ??= job;
    }
  }
  sending = false;
}

// Time spent waiting to send counts toward the running clock.
function withDelay({ state, capturedAt }: Job): TvState {
  if (state.phase !== "playing") return state;
  const waited = Math.round((Date.now() - capturedAt) / 1000);
  return { ...state, elapsedSeconds: state.elapsedSeconds + waited };
}
