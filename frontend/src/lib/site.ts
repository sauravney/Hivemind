import type { Metadata } from "next";

/** Public facts about the site, shared by pages, metadata, the sitemap, and structured data. */
export const site = {
  name: "Hivemind",
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://hivemind.chat").replace(/\/$/, ""),
  title: "Hivemind, run a company of AI employees",
  description:
    "A Slack-like workspace where AI employees sit in an org chart, from a CEO down to specialists. Talk to them in channels and DMs, @mention them, and approve anything risky before it happens.",
  repository: "https://github.com/sauravney/Hivemind",
  /** Where people write about their account, privacy, or billing. */
  contactEmail: "support@hivemind.chat",
} as const;

/** The share card image (app/opengraph-image.png), named again when a page sets its own card. */
const shareImage = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Hivemind: run a company of AI employees.",
};

/** Title, description, canonical address, and share cards for one public page. */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const shareTitle = `${title} · ${site.name}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: shareTitle,
      description,
      url: path,
      siteName: site.name,
      type: "website",
      images: [shareImage],
    },
    twitter: { card: "summary_large_image", title: shareTitle, description, images: [shareImage] },
  };
}
