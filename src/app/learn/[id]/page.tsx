import { notFound, redirect } from "next/navigation";
import CareerApp from "@/components/career-app";
import { authentication } from "@/lib/server/auth";
import { restoreCourse } from "@/lib/server/learning-data";
import { AppError } from "@/lib/server/http";

export default async function Learn({ params }: { params: Promise<{ id: string }> }) {
  const identity = await authentication.requireUser().catch(() => redirect("/login?error=expired"));
  const initial = await restoreCourse(identity, (await params).id).catch((error) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });
  return <CareerApp key={initial.id} durable initial={initial} />;
}
