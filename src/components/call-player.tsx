"use client";

import { useRef, useState } from "react";

/**
 * The call player, with an "Enhance voice" switch: compresses the recording (quiet parts up, loud parts held back) and
 * raises the volume, so a caller who was picked up faintly can be heard. The file itself is not changed.
 */
export function CallPlayer({ src, louderLabel }: { src: string; louderLabel: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const chain = useRef<{ ctx: AudioContext; gain: GainNode; comp: DynamicsCompressorNode; source: MediaElementAudioSourceNode } | null>(null);
  const [louder, setLouder] = useState(false);

  function toggle() {
    const el = audio.current;
    if (!el) return;
    if (!chain.current) {
      // The normal address redirects to file storage on another site, which the browser would mute once the sound
      // goes through Web Audio. Switch to this site's own stream first, keeping the place and play state.
      const at = el.currentTime;
      const playing = !el.paused;
      el.src = `${src}?stream=1`;
      if (at > 0 || playing)
        el.addEventListener(
          "loadedmetadata",
          () => {
            el.currentTime = at;
            if (playing) void el.play();
          },
          { once: true },
        );
      el.load();
      const ctx = new AudioContext();
      const source = ctx.createMediaElementSource(el);
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -45;
      comp.knee.value = 20;
      comp.ratio.value = 8;
      comp.attack.value = 0.005;
      comp.release.value = 0.25;
      const gain = ctx.createGain();
      source.connect(comp).connect(gain).connect(ctx.destination);
      chain.current = { ctx, gain, comp, source };
    }
    const { ctx, gain, comp } = chain.current;
    void ctx.resume();
    const on = !louder;
    // Off: the compressor is made neutral, so the sound is as recorded.
    comp.threshold.value = on ? -45 : 0;
    comp.ratio.value = on ? 8 : 1;
    gain.gain.value = on ? 5 : 1;
    setLouder(on);
  }

  return (
    <div className="flex items-center gap-2">
      <audio ref={audio} controls preload="none" src={src} className="h-9 w-full max-w-80" />
      <button
        type="button"
        onClick={toggle}
        aria-pressed={louder}
        className={`shrink-0 rounded-md border px-2 py-1 text-xs font-medium ${louder ? "border-brand-600 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="me-1 inline-block size-3.5 align-[-2px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <path d="M3 10v4M7 7v10M11 4v16M15 8v8M19 11v2" />
        </svg>
        {louderLabel}
      </button>
    </div>
  );
}
