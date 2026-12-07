/**
 * Painel escondido do modo mock (Alt+Shift+M): troca o plano da organização e
 * simula o WhatsApp desconectado. Só existe com `VITE_MOCKS=1`.
 */
import { PLAN_LABELS, PLANS, type Plan } from "@nexo/shared";
import { useEffect, useState } from "react";
import { mockConnection, mockPlan, setMockConnection, setMockPlan } from "./state.ts";

export function MockPanel() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.code === "KeyM") setOpen((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!open) return null;
  const plan = mockPlan();
  const conn = mockConnection();
  return (
    <div
      role="dialog"
      aria-label="Modo mock"
      style={{
        position: "fixed",
        right: 12,
        bottom: 88,
        zIndex: 90,
        background: "#fff",
        border: "1px solid var(--line-strong)",
        borderRadius: 12,
        padding: 14,
        width: 260,
        boxShadow: "0 12px 32px rgb(20 38 43 / 0.18)",
        fontSize: 13,
      }}
    >
      <div className="label" style={{ marginBottom: 8 }}>
        Modo mock
      </div>
      <label className="field">
        <span className="field-label">Plano da Clínica Aurora</span>
        <select
          className="input"
          value={plan}
          onChange={(e) => {
            setMockPlan(e.target.value as Plan);
            window.location.reload();
          }}
        >
          {PLANS.map((p) => (
            <option key={p} value={p}>
              {PLAN_LABELS[p]}
            </option>
          ))}
        </select>
      </label>
      <label className="toggle-row" style={{ marginTop: 10 }}>
        <input
          type="checkbox"
          checked={conn === "disconnected"}
          onChange={(e) => {
            setMockConnection(e.target.checked ? "disconnected" : "connected");
            window.location.reload();
          }}
        />
        WhatsApp desconectado
      </label>
      <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>
        A página recarrega e os dados voltam ao início.
      </p>
    </div>
  );
}
