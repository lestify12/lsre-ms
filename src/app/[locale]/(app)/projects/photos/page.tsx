import Link from "next/link";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { projectsForPhotos } from "@/lib/services/projects";
import { BulkPhotos } from "./bulk-photos";

/** Reads the signed-in user and every project; nothing to prerender. */
export const instant = false;

export default async function BulkProjectPhotosPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const t = m.projects;
  if (!can(user, "manageProjects")) return <NoAccess message={m.common.noAccess} />;
  const projects = await projectsForPhotos();
  const withPhoto = projects.filter((p) => p.hasCover).length;
  return (
    <>
      <PageHeader
        title={t.photosTitle}
        subtitle={t.photosSubtitle.replace("{with}", String(withPhoto)).replace("{total}", String(projects.length))}
        actions={
          <Link href={`/${locale}/projects`} className="text-sm font-medium text-brand-700 hover:underline">
            ← {t.title}
          </Link>
        }
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <BulkPhotos
          projects={projects}
          t={{
            choose: t.photosChoose,
            chooseFolder: t.photosChooseFolder,
            drop: t.photosDrop,
            hint: t.photosHint,
            reading: t.photosReading,
            replace: t.photosReplace,
            upload: t.photosUpload,
            uploading: t.photosUploading,
            file: t.photosFile,
            project: t.photosProject,
            status: m.common.status,
            matched: t.photosMatched,
            noMatch: t.photosNoMatch,
            several: t.photosSeveral,
            sameProject: t.photosSameProject,
            hasPhoto: t.photosHasPhoto,
            done: t.photosDone,
            failed: t.photosFailed,
            clear: t.photosClear,
            summary: t.photosSummary,
            pickProject: t.photosPick,
            searchProject: t.photosSearch,
            noProjects: t.photosNone,
            moreProjects: t.photosMore,
          }}
        />
        <Card>
          <ol className="space-y-3 text-sm leading-6 text-zinc-700">
            <li>{t.photosStep1}</li>
            <li>{t.photosStep2}</li>
            <li>{t.photosStep3}</li>
            <li>{t.photosStep4}</li>
          </ol>
        </Card>
      </div>
    </>
  );
}
