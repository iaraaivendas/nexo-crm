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

/** Mostra um aviso curto (22-toast). Some sozinho em 4 s. */
export function toast(text: string, tone: Tone = "success") {
  const id = ++seq;
  items = [...items.slice(-2), { id, text, tone, closing: false }];
  emit();
  window.setTimeout(() => dismiss(id), 4000);
}
toast.error = (text: string) => toast(text, "error");
toast.info = (text: string) => toast(text, "info");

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
