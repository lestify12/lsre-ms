"use client";

import { mailLogoutAction } from "@/actions/webmail";
import { useMail } from "../mail-context";
import { turnOffMailPush } from "../push-client";

/** Signs out; first stops alerts for this device, so the server forgets its stored password for it. */
export function SignOutForm({ className, children }: { className?: string; children: React.ReactNode }) {
  const { base } = useMail();
  return (
    <form
      className={className}
      action={async () => {
        await Promise.race([turnOffMailPush(base === "").catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
        await mailLogoutAction();
      }}
    >
      {children}
    </form>
  );
}
