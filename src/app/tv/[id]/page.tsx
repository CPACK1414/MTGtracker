import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TvScoreboard from "@/components/TvScoreboard";
import { isUuid } from "@/lib/tv";

export const metadata: Metadata = { title: "Live scoreboard" };

export default async function TvPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return <TvScoreboard roomId={id} />;
}
