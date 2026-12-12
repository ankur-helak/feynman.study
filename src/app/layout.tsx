import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nextstep — A learning plan for your next role",
  description: "Turn your experience and career goal into a practical course that fits your schedule.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
