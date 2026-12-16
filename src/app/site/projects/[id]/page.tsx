import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteProject } from "@/lib/services/website";
import { OFFICE } from "../../contact-info";
import { EnquiryForm } from "../../enquiry-form";
import { Badge, beds, NoPhoto, price, quarter, TYPE_LABEL } from "../../ui";

type Params = Promise<{ id: string }>;

const STATUS = { pre_launch: "Pre-launch", launched: "Launched", under_construction: "Under construction" } as const;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  await connection();
  const project = await siteProject((await params).id);
  return { title: project ? `${project.name}, ${project.community ?? "Dubai"}` : "Project" };
}

export default function ProjectPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="mx-auto h-[70vh] max-w-7xl px-5 pt-10" aria-hidden />}>
      <Project params={params} />
    </Suspense>
  );
}

async function Project({ params }: { params: Params }) {
  await connection();
  const p = await siteProject((await params).id);
  if (!p) notFound();
  const facts: [string, string][] = [
    ["Developer", p.developer],
    ["Community", p.community ?? "Dubai"],
    ["Handover", quarter(p.handover) ?? "To be announced"],
    ["Status", STATUS[p.status]],
    ["Starting price", p.fromPrice ? price(p.fromPrice) : "On request"],
    ...(p.plan ? [["Payment plan", p.plan] as [string, string]] : []),
    ...(p.reraProjectNumber ? [["RERA project no.", p.reraProjectNumber] as [string, string]] : []),
  ];
  return (
    <div className="mx-auto max-w-7xl px-5 pt-6">
      <nav aria-label="Breadcrumb" className="text-[13px] text-zinc-500">
        <Link href="/projects" className="hover:text-zinc-950">
          Off-plan
        </Link>{" "}
        / <span className="text-zinc-800">{p.community ?? "Dubai"}</span>
      </nav>

      <div className="mt-4 aspect-[16/10] overflow-hidden rounded-xl md:aspect-[21/9]">
        <NoPhoto label="Project images coming soon" />
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1.7fr_1fr]">
        <div>
          {p.plan ? <Badge tone="dark">{p.plan} plan</Badge> : null}
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-950 md:text-4xl">{p.name}</h1>
          <p className="mt-1 text-[15px] text-zinc-500">
            {p.community ?? "Dubai"} · by {p.developer}
          </p>

          <dl className="mt-8 grid grid-cols-2 border-s border-t border-zinc-200 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="border-e border-b border-zinc-200 px-4 py-3">
                <dt className="text-[12px] text-zinc-500">{k}</dt>
                <dd className="mt-0.5 text-[15px] font-medium text-zinc-950">{v}</dd>
              </div>
            ))}
          </dl>

          {p.unitTypes.length ? (
            <section className="mt-10">
              <h2 className="text-xl font-semibold tracking-tight text-zinc-950">Available units</h2>
              <table className="mt-3 w-full text-left text-[15px]">
                <thead className="text-[12px] text-zinc-500">
                  <tr className="border-b border-zinc-200">
                    <th className="py-2 font-normal">Type</th>
                    <th className="py-2 font-normal">Size from</th>
                    <th className="py-2 text-end font-normal">Price from</th>
                  </tr>
                </thead>
                <tbody>
                  {p.unitTypes.map((u) => (
                    <tr key={`${u.propertyType}:${u.bedrooms}`} className="border-b border-zinc-100">
                      <td className="py-2.5 text-zinc-950">{[beds(u.bedrooms), TYPE_LABEL[u.propertyType]].filter(Boolean).join(" ")}</td>
                      <td className="py-2.5 text-zinc-600 tabular-nums">{u.sizeFrom ? `${u.sizeFrom.toLocaleString("en-US")} sq ft` : "–"}</td>
                      <td className="py-2.5 text-end font-medium text-zinc-950 tabular-nums">{price(u.fromPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {p.planSteps.length ? (
            <section className="mt-10">
              <h2 className="text-xl font-semibold tracking-tight text-zinc-950">Payment plan</h2>
              <ol className="mt-3">
                {p.planSteps.map((s, i) => (
                  <li key={i} className="flex items-center justify-between gap-4 border-b border-zinc-100 py-2.5 text-[15px]">
                    <span className="text-zinc-800">{s.label}</span>
                    <span className="font-medium text-zinc-950 tabular-nums">{s.percent}%</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-xl border border-zinc-200 p-5">
            <p className="text-lg font-semibold text-zinc-950">Get the brochure and floor plans</p>
            <a href={OFFICE.phoneHref} className="mt-1 mb-4 block text-sm text-zinc-600 hover:text-zinc-950">
              or call {OFFICE.phone}
            </a>
            <EnquiryForm interest="offplan" project={p.name} submitLabel="Send" />
          </div>
        </aside>
      </div>
    </div>
  );
}
