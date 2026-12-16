import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { Button, cn, HivemindMark } from "@/components/ui";
import { ArrowUpRight, AtSign, FileText } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { FeatureSlider, Slide } from "./feature-slider";
import { DEFAULT_TEAM, FEATURES } from "./features-data";
import { Parallax, Reveal, ScrollWords } from "./motion";
import { GlassTile } from "./page-intro";
import { Screenshot } from "./screenshot";
import { COLUMN, CTA_ON_GREEN, HEADING, SERIF } from "./styles";

const WORKS_WITH = ["GitHub", "Notion", "Linear", "Any MCP server"];

const STEPS = [
  {
    title: "Meet your team",
    body: "Your company starts with a CEO, four executives, and a specialist under each. Hire more, edit their playbooks, or move them around the org chart.",
  },
  {
    title: "Talk in channels and DMs",
    body: "@mention up to three employees in a channel and each replies in turn, as themselves. Or DM anyone for a one-on-one.",
  },
  {
    title: "Approve, and it's done",
    body: "When an employee wants to change something, they stop and ask. Nothing happens until you click Allow.",
  },
] as const;

/** Phases still to come, from the README. */
const COMING_NEXT = [
  ["Tickets and docs", "A board, comments, history, and versioned docs employees can manage."],
  ["Delegation", "Managers hand work down the org chart and employees discuss with each other."],
  ["Background work", "Employees keep working while you're away, with standups and notifications."],
] as const;

const delay = (seconds: number) => ({ "--delay": `${seconds}s` }) as CSSProperties;

/** Wide screenshots on a slide: the slide is 27rem wide less its padding. */
const SLIDE_SIZES = "(min-width: 640px) 23rem, 80vw";

/** The home page's content. Also shown behind the log-in and sign-up modal. */
export function Home() {
  const feature = (id: string) => FEATURES.find((item) => item.id === id)!;

  return (
    <>
      <section className="px-2.5 pt-2.5 sm:px-3 sm:pt-3">
        <div className="green-panel grain relative isolate overflow-hidden rounded-[2rem] pb-56 text-center text-white sm:rounded-[2.5rem] sm:pb-72">
          {/* Glass tiles at different depths, drifting apart as the page scrolls. */}
          <Parallax
            from="page"
            speed={0.32}
            className="absolute top-40 left-[7%] -z-10 hidden lg:block"
          >
            <GlassTile className="size-32 -rotate-12" />
          </Parallax>
          <Parallax
            from="page"
            speed={0.14}
            className="absolute top-[26rem] left-[16%] -z-10 hidden lg:block"
          >
            <GlassTile className="size-16 rotate-6" />
          </Parallax>
          <Parallax
            from="page"
            speed={0.24}
            className="absolute top-36 right-[9%] -z-10 hidden lg:block"
          >
            <GlassTile className="size-24 rotate-[18deg]" />
          </Parallax>
          <Parallax
            from="page"
            speed={0.42}
            className="absolute top-[24rem] right-[5%] -z-10 hidden lg:block"
          >
            <GlassTile className="size-40 -rotate-6" />
          </Parallax>

          <div className={cn(COLUMN, "pt-36 sm:pt-48")}>
            <h1 className="mx-auto mt-8 max-w-5xl text-[2.65rem] leading-[0.98] font-medium tracking-[-0.05em] sm:text-7xl lg:text-[5.75rem]">
              <span className="rise block" style={delay(0.08)}>
                Run a company of
              </span>
              <span className="rise block" style={delay(0.2)}>
                <em className={SERIF}>AI employees</em>
              </span>
            </h1>
            <p
              className="rise mx-auto mt-7 max-w-2xl text-lg leading-relaxed text-white/75 sm:text-xl"
              style={delay(0.32)}
            >
              A Slack-like workspace where AI employees sit in an org chart, from a CEO down to
              specialists. Talk to them in channels and DMs, and they answer as themselves. Anything
              risky waits for your approval.
            </p>
            <div
              className="rise mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row"
              style={delay(0.44)}
            >
              <Button asChild className={cn(CTA_ON_GREEN, "w-full sm:w-auto")}>
                <Link href="/signup">Get started free</Link>
              </Button>
              <Button
                asChild
                variant="ghost"
                className="h-12 w-full rounded-full border border-white/25 px-7 text-base text-white hover:bg-white/10 sm:w-auto"
              >
                <Link href="/features">See features</Link>
              </Button>
            </div>
          </div>
        </div>

        {/* The product, half on the green and half on the white, with two cards floating off it. */}
        <div className="relative z-10 mx-auto -mt-44 max-w-5xl px-2 sm:-mt-60 sm:px-6">
          <Parallax from="page" speed={-0.05}>
            <div className="rise" style={delay(0.6)}>
              <Screenshot
                name="channelThread"
                preload
                sizes="(min-width: 1024px) 61rem, 100vw"
                className="rounded-[1.25rem] sm:rounded-3xl"
              />
            </div>
          </Parallax>
          <Parallax
            from="page"
            speed={-0.16}
            className="absolute top-24 -left-24 z-10 hidden w-60 xl:block"
          >
            <div className="drift border-line -rotate-3 rounded-2xl border bg-white p-4 text-left text-sm shadow-[0_30px_60px_-30px_rgba(6,36,30,0.5)]">
              <p className="text-muted flex items-center gap-2 text-xs">
                <AtSign className="size-3.5" /> Mention anyone
              </p>
              <ul className="mt-3 flex flex-col gap-2.5">
                {DEFAULT_TEAM.executives.slice(0, 2).map((person) => (
                  <li key={person.name} className="flex items-center gap-2.5">
                    <EmployeeAvatar name={person.name} color={person.color} size="sm" />
                    <span className="leading-tight">
                      <span className="block font-medium">{person.name}</span>
                      <span className="text-muted text-xs">{person.title}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Parallax>
          <Parallax
            from="page"
            speed={-0.24}
            className="absolute top-64 -right-20 z-10 hidden w-60 xl:block"
          >
            <div
              className="drift green-panel grain relative isolate rotate-3 overflow-hidden rounded-2xl p-4 text-left text-sm text-white shadow-[0_30px_60px_-30px_rgba(6,36,30,0.6)]"
              style={delay(1.5)}
            >
              <p className="flex items-center gap-2 text-xs text-white/70">
                <FileText className="size-3.5" /> Ananya wants to create
              </p>
              <p className="mt-1.5 font-medium">launch-brief.md</p>
              <div className="mt-3 flex gap-2">
                <span className="text-forest rounded-full bg-white px-4 py-1.5 text-xs font-medium">
                  Allow
                </span>
                <span className="rounded-full border border-white/25 px-4 py-1.5 text-xs font-medium">
                  Decline
                </span>
              </div>
            </div>
          </Parallax>
        </div>
      </section>

      <section aria-labelledby="works-with" className="pt-20 sm:pt-28">
        <h2 id="works-with" className="text-muted text-center text-[0.95rem] font-normal">
          Works with the tools your team already uses
        </h2>
        <div className="marquee-box mt-7 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_18%,black_82%,transparent)]">
          <div className="marquee flex w-max">
            {[0, 1].map((copy) => (
              <ul
                key={copy}
                aria-hidden={copy === 1}
                className="flex shrink-0 items-center gap-14 pr-14 text-2xl font-medium tracking-[-0.03em] sm:text-3xl"
              >
                {[...WORKS_WITH, ...WORKS_WITH, ...WORKS_WITH].map((name, index) => (
                  <li key={index} className="text-forest/80 flex items-center gap-14">
                    {name}
                    <span className="bg-mint size-2.5 rotate-45 rounded-[3px]" />
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </section>

      <section className={cn(COLUMN, "py-28 sm:py-40")}>
        <ScrollWords
          className="text-forest mx-auto max-w-5xl text-[1.9rem] leading-[1.18] font-medium tracking-[-0.035em] sm:text-5xl sm:leading-[1.12]"
          text="Every employee has their own role, manager, persona, playbook, tools, and memory. Ask the CEO for a plan and she splits the work across her team; ask the CFO for numbers and he searches your documents first. You stay in charge of anything that matters."
        />
      </section>

      {/* The org chart: the default team drawn out, beside the real Team page. */}
      <section aria-labelledby="team-title" className={COLUMN}>
        <Reveal>
          <h2 id="team-title" className={cn(HEADING, "max-w-3xl")}>
            Your AI team, <em className={SERIF}>ready on day one</em>
          </h2>
          <p className="text-muted mt-5 max-w-2xl text-lg leading-relaxed">
            {feature("employees").summary}
          </p>
        </Reveal>
        <div className="mt-14 grid items-start gap-10 lg:grid-cols-[22rem_1fr]">
          <Reveal>
            <OrgChart />
          </Reveal>
          <Reveal delay={0.1}>
            <Screenshot name="team" sizes="(min-width: 1024px) 44rem, 100vw" />
          </Reveal>
        </div>
      </section>

      <section
        id="features"
        aria-labelledby="features-title"
        className="scroll-mt-24 pt-28 sm:pt-40"
      >
        <Reveal className={COLUMN}>
          <h2 id="features-title" className={cn(HEADING, "max-w-3xl")}>
            Everything your team does, <em className={SERIF}>in one workspace</em>
          </h2>
          <p className="text-muted mt-5 max-w-xl text-lg leading-relaxed">
            Channels, DMs, documents, skills, and connected apps, with you approving anything that
            changes your workspace.
          </p>
        </Reveal>

        {/* Not inside Reveal: the slider pins itself to the screen and is far taller than it. */}
        <div className="mt-12">
          <FeatureSlider label="What Hivemind does">
            <Slide tone="white" label="Mentions" title="@mention anyone and they reply in turn">
              <Screenshot name="mention" sizes={SLIDE_SIZES} />
            </Slide>
            <Slide tone="mint" label="DMs and tools" title="Ask in a DM, get the numbers">
              <Screenshot name="dmTools" sizes={SLIDE_SIZES} />
            </Slide>
            <Slide tone="green" label="Approvals" title={feature("approvals").title}>
              <Screenshot name="approval" sizes={SLIDE_SIZES} className="border-white/15" />
            </Slide>
            <Slide tone="white" label="Assistant chat" title={feature("assistant").title}>
              <Screenshot name="assistantChat" sizes={SLIDE_SIZES} />
            </Slide>
            <Slide tone="mint" label="Documents" title={feature("documents").title}>
              <Screenshot name="documents" sizes={SLIDE_SIZES} />
            </Slide>
            <Slide tone="white" label="Skills" title={feature("skills").title}>
              <Screenshot name="skills" sizes={SLIDE_SIZES} />
            </Slide>
            <Slide tone="green" label="Connected apps" title={feature("connectors").title}>
              <Screenshot name="connectors" sizes={SLIDE_SIZES} className="border-white/15" />
            </Slide>
          </FeatureSlider>
        </div>

        <ul className={cn(COLUMN, "mt-24 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-4")}>
          {["conversations", "memory", "teams", "security"].map(feature).map((item, index) => (
            <Reveal as="li" key={item.id} delay={index * 0.08}>
              <span className="bg-paper text-forest grid size-11 place-items-center rounded-full">
                <item.icon aria-hidden="true" className="size-5" />
              </span>
              <h3 className="mt-5 text-lg font-medium tracking-[-0.02em]">{item.title}</h3>
              <p className="text-muted mt-2 text-[0.95rem] leading-relaxed">{item.summary}</p>
            </Reveal>
          ))}
        </ul>
        <div className={cn(COLUMN, "mt-12")}>
          <Link
            href="/features"
            className="text-forest group inline-flex items-center gap-1.5 font-medium"
          >
            <span className="decoration-forest/30 group-hover:decoration-forest underline underline-offset-[6px] transition-colors">
              See every feature
            </span>
            <ArrowUpRight
              aria-hidden="true"
              className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            />
          </Link>
        </div>
      </section>

      {/* Three cards that stack on top of each other as the page scrolls. */}
      <section aria-labelledby="how-title" className={cn(COLUMN, "pt-28 sm:pt-40")}>
        <Reveal>
          <h2 id="how-title" className={cn(HEADING, "max-w-2xl")}>
            From sign-up to a working team <em className={SERIF}>in minutes</em>
          </h2>
        </Reveal>
        <ol className="mt-14">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="sticky pb-6"
              style={{ top: `${6.5 + index * 1.75}rem` }}
            >
              <div
                className={cn(
                  "relative isolate grid min-h-[22rem] gap-8 overflow-hidden rounded-[2rem] p-8 sm:p-12 md:grid-cols-2 md:items-center",
                  index === 0 && "border-line border bg-white",
                  index === 1 && "bg-paper",
                  index === 2 && "green-panel grain text-white",
                )}
              >
                <div>
                  <span
                    className={cn(
                      "font-serif text-6xl italic",
                      index === 2 ? "text-mint" : "text-accent",
                    )}
                  >
                    {index + 1}
                  </span>
                  <h3 className="mt-5 text-3xl font-medium tracking-[-0.035em] sm:text-4xl">
                    {step.title}
                  </h3>
                  <p
                    className={cn(
                      "mt-4 max-w-md text-lg leading-relaxed",
                      index === 2 ? "text-white/75" : "text-muted",
                    )}
                  >
                    {step.body}
                  </p>
                </div>
                <div aria-hidden="true" className="text-sm md:justify-self-end">
                  {index === 0 ? (
                    <ul className="flex w-full flex-col gap-2 md:w-80">
                      {[DEFAULT_TEAM.ceo, ...DEFAULT_TEAM.executives.slice(0, 2)].map((person) => (
                        <li
                          key={person.name}
                          className="bg-paper flex items-center gap-3 rounded-2xl px-4 py-3"
                        >
                          <EmployeeAvatar name={person.name} color={person.color} size="sm" />
                          <span className="font-medium">{person.name}</span>
                          <span className="text-muted ml-auto text-xs">{person.title}</span>
                        </li>
                      ))}
                    </ul>
                  ) : index === 1 ? (
                    <div className="flex w-full flex-col gap-3 md:w-80">
                      <p className="bg-forest ml-auto max-w-[85%] rounded-3xl rounded-br-lg px-4 py-3 text-white">
                        @Ananya can you get the team aligned on the January launch?
                      </p>
                      <div className="flex max-w-[92%] gap-2.5 rounded-3xl rounded-bl-lg bg-white px-4 py-3 leading-relaxed">
                        <EmployeeAvatar name="Ananya" color="green" size="sm" />
                        <p>
                          <span className="font-medium">Ananya</span>{" "}
                          <span className="text-muted text-xs">CEO</span>
                          <br />
                          On it. @Arjun ships the plans, @Meera writes the copy, @Vikram checks the
                          margin.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur md:w-80">
                      <p className="text-xs text-white/70">Ananya asks</p>
                      <p className="mt-1 text-base font-medium">Create launch-brief.md?</p>
                      <div className="mt-4 flex gap-2">
                        <span className="text-forest rounded-full bg-white px-5 py-2 text-xs font-medium">
                          Allow
                        </span>
                        <span className="rounded-full border border-white/25 px-5 py-2 text-xs font-medium">
                          Decline
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* On a phone: the two phone screenshots, side by side. */}
      <section
        aria-labelledby="phone-title"
        className={cn(COLUMN, "grid items-center gap-14 pt-28 sm:pt-40 md:grid-cols-2")}
      >
        <Reveal>
          <h2 id="phone-title" className={HEADING}>
            Your team, <em className={SERIF}>in your pocket</em>
          </h2>
          <p className="text-muted mt-5 max-w-md text-lg leading-relaxed">
            Channels, threads, and DMs work just as well on a phone. Threads open full screen, and
            unread counts follow you across every open tab and device.
          </p>
        </Reveal>
        <div className="flex justify-center gap-4 sm:gap-6">
          <Reveal className="w-[45%] max-w-[15rem]">
            <Screenshot
              name="phoneChannel"
              sizes="(min-width: 768px) 15rem, 45vw"
              className="rounded-[1.75rem]"
            />
          </Reveal>
          <Reveal delay={0.1} className="mt-12 w-[45%] max-w-[15rem]">
            <Screenshot
              name="phoneNavigation"
              sizes="(min-width: 768px) 15rem, 45vw"
              className="rounded-[1.75rem]"
            />
          </Reveal>
        </div>
      </section>

      <section aria-labelledby="next-title" className={cn(COLUMN, "py-28 sm:py-40")}>
        <Reveal>
          <p className="text-muted text-sm">Coming next</p>
          <h2 id="next-title" className={cn(HEADING, "mt-3 max-w-3xl")}>
            A team that keeps <em className={SERIF}>getting better</em>
          </h2>
        </Reveal>
        <ul className="border-line bg-line mt-12 grid gap-px overflow-hidden rounded-[2rem] border md:grid-cols-3">
          {COMING_NEXT.map(([title, body], index) => (
            <Reveal as="li" key={title} delay={index * 0.08} className="bg-white p-8">
              <span className="text-accent font-serif text-4xl italic">{index + 4}</span>
              <h3 className="mt-4 text-xl font-medium tracking-[-0.02em]">{title}</h3>
              <p className="text-muted mt-2 leading-relaxed">{body}</p>
            </Reveal>
          ))}
        </ul>
      </section>

      <section className="px-2.5 sm:px-3">
        <div className="green-panel grain relative isolate overflow-hidden rounded-[2rem] px-6 py-28 text-center text-white sm:rounded-[2.5rem] sm:py-40">
          <Parallax speed={0.2} className="absolute top-16 left-[10%] -z-10 hidden md:block">
            <GlassTile className="size-28 -rotate-12" />
          </Parallax>
          <Parallax speed={-0.15} className="absolute right-[12%] bottom-20 -z-10 hidden md:block">
            <GlassTile className="size-36 rotate-12" />
          </Parallax>
          <Parallax speed={0.1} className="absolute top-24 right-[26%] -z-10 hidden md:block">
            <GlassTile className="size-14 rotate-6" />
          </Parallax>
          <Reveal>
            <HivemindMark className="mx-auto size-14 rounded-2xl shadow-[0_20px_40px_-16px_rgba(0,0,0,0.5)]" />
            <h2 className="mx-auto mt-8 max-w-3xl text-[2.6rem] leading-[1.0] font-medium tracking-[-0.045em] sm:text-7xl">
              Hire your first <em className={SERIF}>AI team</em>
            </h2>
            <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-white/75">
              Set up a company in a minute. Your CEO is waiting in #general.
            </p>
            <Button asChild className={cn(CTA_ON_GREEN, "mt-10")}>
              <Link href="/signup">Get started free</Link>
            </Button>
          </Reveal>
        </div>
      </section>
    </>
  );
}

/** The default team as a small org chart: the CEO, then each executive with their reports. */
function OrgChart() {
  return (
    <div className="bg-paper rounded-[2rem] p-6 text-sm">
      <TeamCard person={DEFAULT_TEAM.ceo} lead />
      <ul className="border-line mt-2 ml-5 flex flex-col gap-2 border-l pl-4">
        {DEFAULT_TEAM.executives.map((exec) => (
          <li key={exec.name}>
            <TeamCard person={exec} />
            <ul className="border-line mt-2 ml-5 flex flex-col gap-2 border-l pl-4">
              {exec.reports.map((report) => (
                <li key={report.name}>
                  <TeamCard person={report} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TeamCard({
  person,
  lead = false,
}: {
  person: (typeof DEFAULT_TEAM)["ceo"];
  lead?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl bg-white px-3 py-2",
        lead && "ring-accent/50 ring-2",
      )}
    >
      <EmployeeAvatar name={person.name} color={person.color} size="sm" />
      <span className="leading-tight">
        <span className="block font-medium">{person.name}</span>
        <span className="text-muted text-xs">{person.title}</span>
      </span>
    </div>
  );
}
