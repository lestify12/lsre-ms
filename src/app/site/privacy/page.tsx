import type { Metadata } from "next";
import { OFFICE } from "../contact-info";

export const metadata: Metadata = { title: "Privacy policy" };

const UPDATED = "21 December 2026";

/** Sections of the policy. Meta asks for this page (and the "delete" anchor) before the company's Meta app can go live. */
const SECTIONS: { id: string; title: string; body: React.ReactNode }[] = [
  {
    id: "what",
    title: "What we collect",
    body: (
      <>
        <p>We only collect what you give us, or what we need to help you buy, sell or rent property:</p>
        <ul>
          <li>your name, phone number and email address;</li>
          <li>what you are looking for, such as area, budget, property type and dates;</li>
          <li>messages you send us through this website, WhatsApp, Facebook, Instagram or email;</li>
          <li>details of a property you ask us to sell or let;</li>
          <li>documents needed for a deal, such as an Emirates ID or passport copy, when you agree to a transaction.</li>
        </ul>
      </>
    ),
  },
  {
    id: "where",
    title: "Where it comes from",
    body: (
      <ul>
        <li>forms on this website;</li>
        <li>WhatsApp messages to our company number;</li>
        <li>Facebook and Instagram lead forms and direct messages to our pages;</li>
        <li>property portals, such as Property Finder, Bayut and Dubizzle, when you send an enquiry about one of our listings;</li>
        <li>calls, emails and visits to our office.</li>
      </ul>
    ),
  },
  {
    id: "use",
    title: "How we use it",
    body: (
      <ul>
        <li>to answer your enquiry and show you suitable properties;</li>
        <li>to arrange viewings, offers, contracts and payments;</li>
        <li>to meet our legal duties under UAE law and Dubai Land Department and RERA rules;</li>
        <li>to tell you about new properties, only if you agreed to hear from us. You can say stop at any time.</li>
      </ul>
    ),
  },
  {
    id: "share",
    title: "Who we share it with",
    body: (
      <>
        <p>We do not sell your data. We share it only when needed:</p>
        <ul>
          <li>with the other party to a deal, such as the buyer, seller, landlord, tenant or developer;</li>
          <li>with government bodies when the law requires it, such as the Dubai Land Department;</li>
          <li>
            with service providers who run our systems for us: Meta (WhatsApp, Facebook and Instagram messaging), our cloud hosting and database providers,
            and our email provider. Some of them may store data outside the UAE, under contracts that protect it.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "keep",
    title: "How long we keep it",
    body: (
      <p>
        We keep your details while we are helping you, and after a deal for as long as UAE law requires us to keep records. Enquiries that do not lead to a
        deal are deleted when they are no longer needed.
      </p>
    ),
  },
  {
    id: "security",
    title: "Keeping it safe",
    body: (
      <p>
        Only our staff who work on your enquiry can see your details. Our systems use encrypted connections, sign-in codes for staff and encrypted storage
        for documents.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: <p>This website does not use advertising or tracking cookies.</p>,
  },
  {
    id: "rights",
    title: "Your rights",
    body: (
      <p>
        You can ask us what data we hold about you, ask us to correct it, ask us to delete it, or tell us to stop sending you marketing. These rights follow
        the UAE Personal Data Protection Law (Federal Decree-Law No. 45 of 2021).
      </p>
    ),
  },
  {
    id: "delete",
    title: "Deleting your data",
    body: (
      <>
        <p>To have your data deleted, including data that came from WhatsApp, Facebook or Instagram:</p>
        <ol>
          <li>
            Email{" "}
            <a href={`mailto:${OFFICE.email}?subject=Delete%20my%20data`} className="font-medium text-zinc-950 underline">
              {OFFICE.email}
            </a>{" "}
            with the subject “Delete my data”.
          </li>
          <li>Include the phone number or email address you used with us.</li>
        </ol>
        <p>
          We will confirm within 30 days. We may keep records that the law requires us to keep, such as signed contracts, and we will tell you if that
          applies.
        </p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-5 pt-10 md:pt-14">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 md:text-[40px]">Privacy policy</h1>
      <p className="mt-2 text-sm text-zinc-500">Last updated {UPDATED}</p>
      <p className="mt-6 text-[17px] leading-7 text-zinc-800">
        This policy explains how Luxe Signature Real Estate L.L.C (“we”) handles the personal data of people who contact us or use this website.
      </p>

      <div className="mt-10 space-y-10">
        {SECTIONS.map((s) => (
          <section key={s.id} id={s.id} className="scroll-mt-24">
            <h2 className="text-xl font-semibold tracking-tight text-zinc-950">{s.title}</h2>
            <div className="mt-3 space-y-3 text-[16px] leading-7 text-zinc-700 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:ps-5 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:ps-5">
              {s.body}
            </div>
          </section>
        ))}

        <section id="contact" className="rounded-xl bg-zinc-100 p-6">
          <h2 className="text-xl font-semibold tracking-tight text-zinc-950">Contact</h2>
          <div className="mt-3 space-y-1 text-[16px] leading-7 text-zinc-700">
            <p className="font-medium text-zinc-950">Luxe Signature Real Estate L.L.C</p>
            <p>{OFFICE.address.join(", ")}</p>
            <p>
              <a href={OFFICE.phoneHref} className="text-zinc-950 hover:underline">
                {OFFICE.phone}
              </a>
              {" · "}
              <a href={`mailto:${OFFICE.email}`} className="text-zinc-950 hover:underline">
                {OFFICE.email}
              </a>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
