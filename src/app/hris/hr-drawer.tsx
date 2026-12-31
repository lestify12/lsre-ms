import type { ReactNode } from "react";
import { FormDrawer, type DrawerSize } from "@/components/drawer";
import { cx, primaryButton, secondaryButton } from "./ui";

const LOOK = {
  primary: primaryButton,
  secondary: secondaryButton,
  link: "inline-flex items-center gap-1.5 text-[13px] font-semibold text-blue-700 hover:underline",
  quiet: "inline-flex items-center gap-1 text-[12px] font-medium text-slate-400 hover:text-slate-700",
};

/**
 * The HRIS's forms open in a drawer from the side (the CRM's drawer, in HRIS button styles). The form inside closes the
 * drawer when it saves and a "Saved" note shows; a message from the server stays in the drawer to be read.
 */
export function HrDrawer({
  label,
  title,
  description,
  size = "lg",
  look = "secondary",
  icon,
  className,
  defaultOpen,
  children,
}: {
  label: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  size?: DrawerSize;
  look?: keyof typeof LOOK;
  icon?: ReactNode;
  className?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <FormDrawer label={label} title={title} description={description} size={size} variant="bare" className={cx(LOOK[look], className)} icon={icon} defaultOpen={defaultOpen}>
      {children}
    </FormDrawer>
  );
}
