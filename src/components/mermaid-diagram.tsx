"use client";

import { useEffect, useId, useRef, useState } from "react";

/** Renders a Mermaid diagram client-side. Falls back to the source text if rendering fails. */
export function MermaidDiagram({ chart, title }: { chart: string; title: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({ startOnLoad: false, theme: "neutral", securityLevel: "strict" });
        const { svg } = await mermaid.render(`diagram-${reactId}`, chart);
        if (!cancelled && ref.current) ref.current.innerHTML = svg;
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [chart, reactId]);

  if (failed) {
    return (
      <figure>
        <figcaption className="sr-only">{title}</figcaption>
        <pre className="overflow-x-auto rounded-md bg-navy-50/70 p-4 font-mono text-xs text-navy-900">{chart}</pre>
        <p className="mt-2 text-xs text-slate-400">Diagram source shown because live rendering was unavailable.</p>
      </figure>
    );
  }
  return (
    <figure>
      <figcaption className="sr-only">{title}</figcaption>
      <div ref={ref} role="img" aria-label={title} className="overflow-x-auto [&_svg]:mx-auto [&_svg]:max-w-full" />
    </figure>
  );
}
