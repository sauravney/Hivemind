import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal-page";
import { pageMetadata, site } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Privacy policy",
  description: "What Hivemind collects, why, who processes it, and how to see or delete your data.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="2026-12-16">
      <p>
        This policy explains what Hivemind collects when you use hivemind.chat, why, and the choices
        you have. We collect only what we need to run the service, and we don&apos;t sell your data.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account details:</strong> your name, email address, and a hash of your password.
        </li>
        <li>
          <strong>What you put in Hivemind:</strong> your AI employees and their personas and
          playbooks, channel and DM messages, assistant chats, uploaded documents, skills, memory,
          and the settings of apps you connect.
        </li>
        <li>
          <strong>Usage and security records:</strong> how much AI usage you consume, sign-ins and
          other security events with the IP address they came from, and your signed-in devices.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>
          To run Hivemind: let your AI employees and the assistant answer your messages, search your
          documents, and carry out the tasks you approve.
        </li>
        <li>To keep accounts and workspaces secure, prevent abuse, and enforce usage limits.</li>
        <li>
          To send the emails the service needs, such as email verification, password resets, and
          security notices.
        </li>
      </ul>
      <p>We don&apos;t use your documents or chats to train AI models.</p>

      <h2>Who processes it</h2>
      <p>We use these providers to run Hivemind, each only for its part of the service:</p>
      <ul>
        <li>Amazon Web Services: servers, databases, file storage, and email.</li>
        <li>Vercel: hosting the website, and routing AI requests to model providers.</li>
        <li>AI model providers: the content of a request, to produce its answer.</li>
      </ul>

      <h2>Your choices</h2>
      <ul>
        <li>
          See, edit, or delete what Hivemind remembers about you, or switch memory off, in Settings.
        </li>
        <li>
          Delete documents and chats at any time. Owners can delete a team workspace and everything
          in it.
        </li>
        <li>Sign out any device, and turn on two-step sign-in.</li>
        <li>
          To get a copy of your data or delete your account, email{" "}
          <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>.
        </li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        We keep your content until you delete it or your account is closed. Security records are
        kept for a year. Backups are removed on a rolling schedule.
      </p>

      <h2>Cookies</h2>
      <p>
        Hivemind uses only the cookies it needs to keep you signed in and to connect the apps you
        choose. There are no advertising or tracking cookies.
      </p>

      <h2>Changes and contact</h2>
      <p>
        If this policy changes in a way that matters, we&apos;ll tell you by email or in the app.
        Questions? Email <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>.
      </p>
    </LegalPage>
  );
}
