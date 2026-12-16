import { cn } from "@/components/ui";
import Image, { type StaticImageData } from "next/image";
import approval from "./screenshots/approval.png";
import assistantChat from "./screenshots/assistant-chat.png";
import channelThread from "./screenshots/channel-thread.png";
import connectors from "./screenshots/connectors.png";
import dmTools from "./screenshots/dm-tools.png";
import documents from "./screenshots/documents.png";
import mention from "./screenshots/mention.png";
import phoneChannel from "./screenshots/phone-channel.png";
import phoneNavigation from "./screenshots/phone-navigation.png";
import skills from "./screenshots/skills.png";
import team from "./screenshots/team.png";

/** Screenshots of the running app (the same ones as the README), with what each shows. */
export const SCREENSHOTS = {
  channelThread: {
    src: channelThread,
    alt: "A channel with replies from the CEO, CTO, and CMO, and a thread open on the right",
  },
  team: {
    src: team,
    alt: "The Team page: an org chart with Ananya (CEO) at the top and her profile open on the right",
  },
  mention: { src: mention, alt: "The @ menu listing employees with their titles" },
  dmTools: { src: dmTools, alt: "The CFO searches documents, then answers with a margin table" },
  approval: {
    src: approval,
    alt: "Ananya asks for approval to create launch-brief.md, with Decline and Allow buttons",
  },
  assistantChat: {
    src: assistantChat,
    alt: "An assistant answer with a comparison table and takeaways",
  },
  documents: {
    src: documents,
    alt: "Uploaded files indexed for search, with page and passage counts",
  },
  skills: { src: skills, alt: "Built-in skills such as meeting notes and decision memos" },
  connectors: { src: connectors, alt: "GitHub, Notion, and Linear ready to connect" },
  phoneChannel: { src: phoneChannel, alt: "#general on a phone" },
  phoneNavigation: {
    src: phoneNavigation,
    alt: "The navigation drawer on a phone, with channels, unread counts, and DMs",
  },
} satisfies Record<string, { src: StaticImageData; alt: string }>;

export type ScreenshotName = keyof typeof SCREENSHOTS;

/** A screenshot of the app in a soft frame. */
export function Screenshot({
  name,
  sizes,
  preload = false,
  className,
}: {
  name: ScreenshotName;
  /** How wide it shows, so the browser downloads the right size. */
  sizes: string;
  /** Only for the first screenshot on a page. */
  preload?: boolean;
  className?: string;
}) {
  const shot = SCREENSHOTS[name];
  return (
    <div
      className={cn(
        "border-line overflow-hidden rounded-2xl border bg-white shadow-[0_40px_80px_-40px_rgba(6,36,30,0.45)]",
        className,
      )}
    >
      <Image
        src={shot.src}
        alt={shot.alt}
        sizes={sizes}
        preload={preload}
        // Screenshots are mostly text, which blurs at the default quality of 75.
        quality={95}
        placeholder="blur"
        className="block h-auto w-full"
      />
    </div>
  );
}
