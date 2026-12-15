import { Suspense, type ReactNode } from "react";
import { FolderPanes } from "./folder-panes";

export default function FolderLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="w-full md:w-80 xl:w-96" />}>
      <FolderPanes>{children}</FolderPanes>
    </Suspense>
  );
}
