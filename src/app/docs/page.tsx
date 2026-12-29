"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Braces, HeartPulse } from "lucide-react";

type SwaggerBundle = ((config: Record<string, unknown>) => unknown) & {
  presets: { apis: unknown };
  plugins: { DownloadUrl: unknown };
};

declare global {
  interface Window {
    SwaggerUIBundle?: SwaggerBundle;
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") resolve();
      else {
        existing.addEventListener("load", () => resolve());
        existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)));
      }
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.body.appendChild(script);
  });
}

export default function DocsPage() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadScript("/swagger-ui/swagger-ui-bundle.js");
        if (cancelled) return;
        const bundle = window.SwaggerUIBundle;
        if (!bundle) throw new Error("Swagger UI bundle did not initialise.");
        bundle({
          url: "/api/openapi",
          dom_id: "#swagger-ui",
          deepLinking: true,
          docExpansion: "list",
          defaultModelsExpandDepth: 1,
          displayRequestDuration: true,
          filter: true,
          tryItOutEnabled: true,
          presets: [bundle.presets.apis],
          plugins: [bundle.plugins.DownloadUrl],
          layout: "BaseLayout",
        });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load the API documentation.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-white">
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href="/swagger-ui/swagger-ui.css" />
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm"><HeartPulse className="h-5 w-5" /></span>
              <span className="text-base font-semibold tracking-tight text-slate-900">MediFlow <span className="font-normal text-slate-400">· API reference</span></span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <a href="/api/openapi" target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <Braces className="h-4 w-4" /> OpenAPI JSON
            </a>
            <Link href="/" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
              <ArrowLeft className="h-4 w-4" /> Home
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-2 py-4 sm:px-6 sm:py-6">
        <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <span className="font-semibold text-slate-800">48 REST endpoints</span> across auth, patients, scheduling, appointments, live queue (including Server-Sent Events), diagnostics, billing, dashboard and administration. Every error follows{" "}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-slate-800 ring-1 ring-slate-200">{`{ error: { code, message, details? } }`}</code>. Authenticate first with <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-slate-800 ring-1 ring-slate-200">POST /api/auth/login</code> (the session cookie is stored by the browser and sent automatically when you use “Try it out”).
        </div>
        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error} — you can still read the raw specification at <a className="font-semibold underline" href="/api/openapi">/api/openapi</a>.
          </div>
        ) : (
          <div id="swagger-ui" />
        )}
      </div>
    </div>
  );
}
