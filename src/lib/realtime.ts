import { createHmac } from "node:crypto";

// Server side of the instant updates, using Ably over plain HTTP. All of it
// is optional: with no ABLY_API_KEY, or if Ably is down, screens fall back
// to checking the database about once a second.
const ABLY_URL = process.env.ABLY_URL ?? "https://main.realtime.ably.net";
const PUBLISH_TIMEOUT_MS = 2000;
const TOKEN_TTL_SECONDS = 6 * 60 * 60;

export type RoomStream = "state" | "actions";

const channelName = (roomId: string, stream: RoomStream) => `room:${roomId}:${stream}`;

export async function publish(roomId: string, stream: RoomStream, data: unknown): Promise<void> {
  const key = process.env.ABLY_API_KEY;
  if (!key) return;
  const channel = encodeURIComponent(channelName(roomId, stream));
  try {
    const res = await fetch(`${ABLY_URL}/channels/${channel}/messages?clientType=server`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(key).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: stream, data: JSON.stringify(data) }),
      signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
    });
    if (!res.ok) console.error("[realtime] publish failed", res.status, await res.text());
  } catch (e) {
    console.error("[realtime] publish failed", e);
  }
}

// A listen-only address for one stream of one room, or null when realtime
// isn't set up. The token inside can't publish or see any other room.
export function streamUrl(roomId: string, stream: RoomStream, clientId: string): string | null {
  const key = process.env.ABLY_API_KEY;
  if (!key) return null;
  const separator = key.indexOf(":");
  const channel = channelName(roomId, stream);
  const now = Math.floor(Date.now() / 1000);

  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ typ: "JWT", alg: "HS256", kid: key.slice(0, separator) })}.${encode({
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
    "x-ably-capability": JSON.stringify({ [channel]: ["subscribe"] }),
    "x-ably-clientId": clientId,
  })}`;
  const signature = createHmac("sha256", key.slice(separator + 1)).update(unsigned).digest("base64url");

  const params = new URLSearchParams({
    v: "1.2",
    channels: channel,
    accessToken: `${unsigned}.${signature}`,
  });
  return `${ABLY_URL}/sse?${params}`;
}
