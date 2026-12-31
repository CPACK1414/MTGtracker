import type { Metadata } from "next";
import TvCodeEntry from "@/components/TvCodeEntry";

export const metadata: Metadata = { title: "Join a game" };

export default function JoinCodePage() {
  return <TvCodeEntry path="/join" hint="On the board in the middle, tap 📱 to see it" />;
}
