import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteProjects } from "@/lib/services/website";
import { CardGrid, field, GridSkeleton, ProjectCard } from "../ui";

export const metadata: Metadata = { title: "Off-plan projects" };

type Search = Promise<Record<string, string | string[] | undefined>>;

const readQ = (sp: Record<string, string | string[] | undefined>) => ((Array.isArray(sp.q) ? sp.q[0] : sp.q) ?? "").trim().slice(0, 80);

export default function ProjectsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="mx-auto max-w-7xl px-5 pt-10 pb-4 md:pt-14">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 md:text-[40px]">Off-plan projects in Dubai</h1>
      <Suspense fallback={<div className="mt-6 h-[60px] rounded-xl bg-zinc-100" aria-hidden />}>
        <Search searchParams={searchParams} />
      </Suspense>
      <div className="mt-8">
        <Suspense fallback={<GridSkeleton count={4} cols={4} />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

async function Search({ searchParams }: { searchParams: Search }) {
  const q = readQ(await searchParams);
  return (
    <form action="/projects" className="mt-6 flex max-w-xl gap-2 rounded-xl bg-zinc-100 p-2">
      <input name="q" type="search" defaultValue={q} placeholder="Project, community or developer" aria-label="Project, community or developer" className={field} />
      <button type="submit" className="h-11 shrink-0 rounded-lg bg-zinc-950 px-6 text-sm font-medium text-white hover:bg-zinc-800">
        Search
      </button>
    </form>
  );
}

async function Results({ searchParams }: { searchParams: Search }) {
  await connection();
  const q = readQ(await searchParams).toLowerCase();
  const all = await siteProjects();
  const projects = q ? all.filter((p) => [p.name, p.community ?? "", p.developer].some((s) => s.toLowerCase().includes(q))) : all;
  return (
    <>
      <p className="mb-6 flex items-center gap-4 text-sm text-zinc-600">
        <span className="font-medium text-zinc-900 tabular-nums">{projects.length === 1 ? "1 project" : `${projects.length} projects`}</span>
        {q ? (
          <Link href="/projects" className="underline underline-offset-4 hover:text-zinc-950">
            Clear search
          </Link>
        ) : null}
      </p>
      {projects.length ? (
        <CardGrid cols={4}>
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </CardGrid>
      ) : (
        <div className="rounded-xl border border-zinc-200 px-6 py-14 text-center">
          <p className="text-lg font-semibold text-zinc-950">No projects match.</p>
          <Link href="/contact?interest=offplan" className="mt-2 inline-block text-sm text-zinc-600 underline underline-offset-4 hover:text-zinc-950">
            Ask about upcoming launches
          </Link>
        </div>
      )}
    </>
  );
}
