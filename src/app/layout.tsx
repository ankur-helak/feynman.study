import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Feynman.study — Learn faster. Understand deeper. Get ahead.",
  description: "An AI-powered learning platform. Turn your experience and career goal into a practical course that fits your schedule.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
