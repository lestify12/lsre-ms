"use client";

import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Whether a popup under `anchor` should open upwards instead: when it does not fit below the anchor in
 * the window and there is more room above. Measured before paint each time it opens, and on resize/scroll.
 */
export function usePopupSide(open: boolean, anchor: RefObject<HTMLElement | null>, popup: RefObject<HTMLElement | null>) {
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const h = (popup.current?.offsetHeight ?? 0) + 12;
      if (!a) return;
      const below = window.innerHeight - a.bottom;
      const above = a.top;
      setUp(below < h && above > below);
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchor, popup]);
  return up;
}
