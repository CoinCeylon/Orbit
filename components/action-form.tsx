"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Copy, Check } from "lucide-react";
import type { ActionState } from "@/app/actions";

export function ActionForm({
  action, children, label, secondary = false, className, danger = false,
}: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  children?: ReactNode; label: string; secondary?: boolean; className?: string; danger?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, { status: "ready" });
  const [copied, setCopied] = useState("");
  return (
    <form action={submit} className={className || "form-stack"}>
      {children}
      <button className={danger ? "button danger" : secondary ? "button secondary" : "button primary"} disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
      {state.message && <p className={state.status === "error" ? "form-error" : "form-success"} role="status">{state.message}</p>}
      {state.link && (
        <div className="link-copy">
          <a href={state.link} target="_blank" rel="noreferrer">{state.link}</a>
          <button className="icon-button" type="button" aria-label="Copy link" onClick={async () => {
            try { await navigator.clipboard.writeText(state.link!); setCopied(state.link!); }
            catch { setCopied(""); }
          }}>{copied === state.link ? <Check size={16} /> : <Copy size={16} />}</button>
        </div>
      )}
    </form>
  );
}
