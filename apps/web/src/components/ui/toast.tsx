import { CircleAlert, CircleCheck, Info, XIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { cssMs } from "../../lib/motion.ts";
import { cn } from "../../lib/utils.ts";

type Tone = "info" | "success" | "error";
interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
  closing: boolean;
  /** Botão de ação no aviso (ex.: "Desfazer"); usar fecha o aviso. */
  action?: { label: string; run: () => void };
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

function dismiss(id: number) {
  items = items.map((t) => (t.id === id ? { ...t, closing: true } : t));
  emit();
  window.setTimeout(
    () => {
      items = items.filter((t) => t.id !== id);
      emit();
    },
    cssMs("--toast-close", 250),
  );
}

function push(item: Omit<ToastItem, "id" | "closing">, ms: number) {
  const id = ++seq;
  items = [...items.slice(-2), { ...item, id, closing: false }];
  emit();
  window.setTimeout(() => dismiss(id), ms);
}

/** Mostra um aviso curto (22-toast). Some sozinho em 4 s. */
export function toast(text: string, tone: Tone = "success") {
  push({ text, tone }, 4000);
}
toast.error = (text: string) => toast(text, "error");
toast.info = (text: string) => toast(text, "info");
/** "Salvo" com "Desfazer" por 5 s: quem edita no lugar pode voltar atrás sem confirmação. */
toast.undo = (text: string, onUndo: () => void) =>
  push({ text, tone: "success", action: { label: "Desfazer", run: onUndo } }, 5000);

function ToastView({ item }: { item: ToastItem }) {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(r);
  }, []);
  const open = entered && !item.closing;
  const Icon = item.tone === "error" ? CircleAlert : item.tone === "info" ? Info : CircleCheck;
  return (
    <div
      className={cn("toast t-toast", item.tone === "error" && "toast--error", open && "is-open")}
      role={item.tone === "error" ? "alert" : "status"}
    >
      <Icon aria-hidden="true" />
      <span style={{ flex: 1, minWidth: 0 }}>{item.text}</span>
      {item.action ? (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            item.action?.run();
            dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      ) : null}
      <button
        type="button"
        className="toast-close"
        aria-label="Fechar aviso"
        onClick={() => dismiss(item.id)}
      >
        <XIcon aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
    () => items,
  );
  return (
    <div className="toasts" aria-live="polite">
      {list.map((t) => (
        <ToastView key={t.id} item={t} />
      ))}
    </div>
  );
}
