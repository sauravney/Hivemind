import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal-page";
import { pageMetadata, site } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Terms of service",
  description:
    "The terms for using Hivemind: accounts, acceptable use, usage limits, AI employees, and your content.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service" updated="2026-12-16">
      <p>
        These terms cover your use of Hivemind at hivemind.chat. By creating an account, you agree
        to them.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>
          Keep your sign-in details safe. You&apos;re responsible for what happens in your account.
        </li>
        <li>Give accurate information, and keep your email address current so we can reach you.</li>
        <li>Workspace owners decide who joins their team workspace and what role they have.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        You own what you put into Hivemind and what it produces for you. You give us permission to
        store and process it only as needed to run the service for you. Make sure you have the right
        to upload what you share.
      </p>

      <h2>Acceptable use</h2>
      <p>Don&apos;t use Hivemind to:</p>
      <ul>
        <li>break the law or infringe anyone&apos;s rights;</li>
        <li>create harmful content, malware, or spam;</li>
        <li>get around usage limits, security controls, or another workspace&apos;s isolation;</li>
        <li>overload, probe, or disrupt the service.</li>
      </ul>
      <p>We may suspend accounts that do.</p>

      <h2>AI employees and AI output</h2>
      <p>
        AI employees are AI models following the role, persona, and playbook you give them. They
        aren&apos;t people, and their answers can be wrong. Check important answers against their
        sources before you rely on them, especially for legal, medical, or financial decisions. You
        decide which tools each employee may use and approve the actions that change your workspace,
        so you&apos;re responsible for what you approve.
      </p>

      <h2>Usage limits</h2>
      <ul>
        <li>
          AI usage is capped per request and per day so costs stay predictable. When you reach a
          limit, AI replies pause until it resets.
        </li>
        <li>We may change these limits, and we&apos;ll tell you before lowering them.</li>
      </ul>

      <h2>The service</h2>
      <p>
        We work to keep Hivemind available and your data safe, but we provide the service as it is,
        without guarantees beyond those the law requires. You can stop using Hivemind at any time.
      </p>

      <h2>Changes and contact</h2>
      <p>
        If these terms change in a way that matters, we&apos;ll tell you before the change takes
        effect. Questions? Email <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>.
      </p>
    </LegalPage>
  );
}
