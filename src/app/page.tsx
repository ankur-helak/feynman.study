import { redirect } from "next/navigation";
import CareerApp from "@/components/career-app";
import { signedInLearning } from "@/lib/server/learning-mode";

export default function Home() {
  if (signedInLearning()) redirect("/dashboard");
  return <CareerApp />;
}
