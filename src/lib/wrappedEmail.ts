import sgMail from "@sendgrid/mail";
import { db } from "@/db";
import { players, wrappedEmailSent } from "@/db/schema";
import { escapeHtml } from "@/lib/dailyRecap";
import { APP_URL, FROM_ADDRESS } from "@/lib/welcomeEmail";
import { getWrapped, type WrappedData } from "@/lib/wrapped";

export function buildWrappedEmail(data: WrappedData): { subject: string; html: string; text: string } {
  const subject = `Your ${data.year} MTG Wrapped is here 🎁`;
  const top = data.topCommanders[0] ?? null;
  const link = `${APP_URL}/wrapped`;
  const winRate = `${Math.round(data.winRate * 100)}%`;
  const hours = (data.secondsPlayed / 3600).toFixed(1);

  const statCell = (value: string, label: string) => `
    <td width="25%" align="center" style="padding:6px 4px;">
      <p style="font-family:Georgia,'Times New Roman',serif;font-weight:700;font-size:28px;color:#f5f6f0;margin:0;">${escapeHtml(value)}</p>
      <p style="font-family:'IBM Plex Mono',Consolas,monospace;font-size:10.5px;letter-spacing:0.08em;text-transform:uppercase;color:#8a8d7e;margin:4px 0 0;">${label}</p>
    </td>`;

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#111210;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#111210;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#17181a;border:1px solid #2a2c26;border-radius:14px;overflow:hidden;">
          ${
            top?.artCropUrl
              ? `<tr><td><img src="${escapeHtml(top.artCropUrl)}" alt="" width="600" style="display:block;width:100%;height:auto;"></td></tr>`
              : ""
          }
          <tr>
            <td style="padding:28px 34px 8px;">
              <p style="font-family:'IBM Plex Mono',Consolas,monospace;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#c084fc;margin:0 0 14px;">MTG Wrapped ${data.year}</p>
              <h1 style="font-family:Georgia,'Times New Roman',serif;font-weight:700;font-size:26px;line-height:1.25;margin:0 0 8px;color:#f5f6f0;">${escapeHtml(data.player.name)}, your year at the table is ready.</h1>
              <p style="font-size:14px;line-height:1.55;color:#a4a696;margin:0;">${escapeHtml(data.periodLabel)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 30px 6px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px dashed #33352d;border-bottom:1px dashed #33352d;">
                <tr>
                  ${statCell(String(data.gamesPlayed), "Games")}
                  ${statCell(String(data.wins), "Wins")}
                  ${statCell(winRate, "Win rate")}
                  ${statCell(hours, "Hours")}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 34px 6px;">
              ${top ? `<p style="font-size:15px;line-height:1.6;color:#c4c6b8;margin:0 0 6px;">Your #1 commander: <strong style="color:#f5f6f0;">${escapeHtml(top.commander ?? top.deckName)}</strong></p>` : ""}
              <p style="font-size:15px;line-height:1.6;color:#c4c6b8;margin:0;">Your table personality: <strong style="color:#f0abfc;">${escapeHtml(data.personality.title)}</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 34px 30px;">
              <a href="${link}" style="display:inline-block;background:#c026d3;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;padding:14px 26px;border-radius:10px;">See your full Wrapped</a>
              <p style="margin:22px 0 0;font-size:12.5px;line-height:1.6;color:#72756a;">Your Wrapped is available in the app all through December — nemesis, rivals, your longest turn, and a card you can share.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${data.player.name}, your ${data.year} MTG Wrapped is ready.`,
    data.periodLabel,
    "",
    `Games: ${data.gamesPlayed}   Wins: ${data.wins}   Win rate: ${winRate}   Hours: ${hours}`,
    ...(top ? [`Your #1 commander: ${top.commander ?? top.deckName}`] : []),
    `Your table personality: ${data.personality.title}`,
    "",
    `See your full Wrapped: ${link}`,
  ].join("\n");

  return { subject, html, text };
}

// Sends each player who played in the season their Wrapped email once —
// a sent row per (player, year) makes re-running this safe.
export async function sendWrappedEmails(
  year: number
): Promise<{ sent: string[]; skipped: number; errors: string[] }> {
  const sendgridApiKey = process.env.SENDGRID_API_KEY;
  if (!sendgridApiKey) return { sent: [], skipped: 0, errors: ["SENDGRID_API_KEY is not configured."] };
  sgMail.setApiKey(sendgridApiKey);

  const [allPlayers, alreadySent] = await Promise.all([
    db.select().from(players),
    db.select().from(wrappedEmailSent),
  ]);
  const sentForYear = new Set(alreadySent.filter((r) => r.year === year).map((r) => r.playerId));

  const sent: string[] = [];
  const errors: string[] = [];
  let skipped = 0;

  for (const player of allPlayers) {
    if (!player.email || sentForYear.has(player.id)) {
      skipped++;
      continue;
    }
    const data = await getWrapped(player.id, year);
    if (!data || data.gamesPlayed === 0) {
      skipped++;
      continue;
    }
    const { subject, html, text } = buildWrappedEmail(data);
    try {
      await sgMail.send({ from: FROM_ADDRESS, to: player.email, subject, html, text });
      await db.insert(wrappedEmailSent).values({ playerId: player.id, year }).onConflictDoNothing();
      sent.push(player.name);
    } catch (e) {
      errors.push(`${player.name}: ${e instanceof Error ? e.message : "send failed"}`);
    }
  }

  return { sent, skipped, errors };
}
