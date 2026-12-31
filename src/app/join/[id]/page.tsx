import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PhoneController from "@/components/PhoneController";
import { isUuid } from "@/lib/tv";

export const metadata: Metadata = { title: "Your life total" };

export default async function JoinPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return <PhoneController roomId={id} />;
}
