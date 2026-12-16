import type { Metadata } from "next";
import type { ReactNode } from "react";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Log in",
  description: "Log in to Hivemind to work with your team of AI employees.",
  path: "/login",
});

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
