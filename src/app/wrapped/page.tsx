import Link from "next/link";
import { getWrapped } from "@/lib/wrapped";
import { resolveWrappedViewer } from "@/lib/wrappedViewer";
import WrappedStory from "@/components/WrappedStory";

export const dynamic = "force-dynamic";

function Message({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-neutral-950 px-6 text-center">
      <p className="text-4xl">🎁</p>
      <h1 className="text-2xl font-bold text-white">{title}</h1>
      <p className="max-w-xs text-sm text-neutral-400">{body}</p>
      <Link href="/" className="mt-4 rounded-full bg-neutral-800 px-5 py-2 text-sm font-semibold text-neutral-200">
        Back to the app
      </Link>
    </div>
  );
}

export default async function WrappedPage({
  searchParams,
}: {
  searchParams: Promise<{ as?: string; year?: string }>;
}) {
  const params = await searchParams;
  const { playerId, year } = await resolveWrappedViewer(params);

  if (!year) {
    return <Message title="MTG Wrapped" body="Your yearly recap shows up every December. Check back then!" />;
  }
  if (!playerId) {
    return (
      <Message
        title="We couldn't find you"
        body="Your Google account isn't linked to a player yet — ask someone to add your email to your player profile."
      />
    );
  }

  const data = await getWrapped(playerId, year);
  if (!data || data.gamesPlayed === 0) {
    return (
      <Message
        title={`No games in ${year} yet`}
        body="Play a game or two and your Wrapped will be waiting for you next December."
      />
    );
  }

  // Local-testing overrides ride along to the share image so it matches.
  const cardQuery = new URLSearchParams();
  if (params.as) cardQuery.set("as", params.as);
  if (params.year) cardQuery.set("year", params.year);

  return <WrappedStory data={data} cardQuery={cardQuery.toString()} />;
}
