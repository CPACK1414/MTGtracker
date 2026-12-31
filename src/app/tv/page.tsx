import type { Metadata } from "next";
import TvCodeEntry from "@/components/TvCodeEntry";

export const metadata: Metadata = { title: "Connect a TV" };

export default function TvCodePage() {
  return <TvCodeEntry hint="On the scoring phone, tap 📺 to see it" />;
}
