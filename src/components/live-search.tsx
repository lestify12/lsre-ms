"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/**
 * A search box that updates the page's `?q=` as the person types, after a short pause, so there is no need to
 * press Enter. Other query parameters stay, except those in `reset` (such as the selected row). Inside a GET form
 * it still works without JavaScript.
 */
export function LiveSearchInput({
  name = "q",
  defaultValue,
  reset = [],
  delay = 300,
  className,
  ...rest
}: { name?: string; defaultValue?: string; reset?: string[]; delay?: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "defaultValue" | "onChange">) {
  const router = useRouter();
  const pathname = usePathname();
  const [value, setValue] = useState(defaultValue ?? "");
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);

  function onChange(next: string) {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const sp = new URLSearchParams(window.location.search);
      if (next.trim()) sp.set(name, next.trim());
      else sp.delete(name);
      for (const k of reset) sp.delete(k);
      const qs = sp.toString();
      startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    }, delay);
  }

  return (
    <input
      {...rest}
      name={name}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoComplete="off"
      aria-busy={pending || undefined}
      className={className}
    />
  );
}
