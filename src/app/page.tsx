import GameApp from "@/components/GameApp";
import { getPlayersWithDecks } from "@/app/actions";
import { currentWrappedYear } from "@/lib/wrappedSeason";

export const dynamic = "force-dynamic";

export default async function Home() {
  const initialPlayers = await getPlayersWithDecks();
  return <GameApp initialPlayers={initialPlayers} wrappedYear={currentWrappedYear()} />;
}
