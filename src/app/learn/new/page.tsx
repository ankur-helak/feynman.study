import { redirect } from "next/navigation";
import CareerApp from "@/components/career-app";
import { authentication } from "@/lib/server/auth";

export default async function NewCourse() {
  await authentication.requireUser().catch(() => redirect("/login?error=expired"));
  return <CareerApp durable />;
}
