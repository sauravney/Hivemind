import type { Metadata } from "next";
import type { ReactNode } from "react";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Create your account",
  description: "Create a free Hivemind account: a workspace for your company of AI employees.",
  path: "/signup",
});

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
