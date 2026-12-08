import { useRef } from "react";
import { cssMs } from "./motion.ts";

/**
 * Erro de formulário com a tremida da 12-error-state-shake: borda, mensagem e os campos
 * `.t-input` dentro do `wrap` balançam uma vez. `clear` tira o estado de erro.
 */
export function useShake() {
  const wrap = useRef<HTMLDivElement>(null);
  const shakeTimer = useRef(0);
  const show = () => {
    const w = wrap.current;
    if (!w) return;
    const inputs = w.querySelectorAll<HTMLElement>(".t-input");
    w.classList.add("is-error");
    const total = cssMs("--shake-dur-a", 80) * 2 + cssMs("--shake-dur-b", 60) * 2;
    for (const el of inputs) {
      el.classList.add("is-error");
      el.classList.remove("is-shaking");
      void el.offsetWidth;
      el.classList.add("is-shaking");
    }
    window.clearTimeout(shakeTimer.current);
    shakeTimer.current = window.setTimeout(() => {
      for (const el of inputs) el.classList.remove("is-shaking");
    }, total + 20);
  };
  const clear = () => {
    const w = wrap.current;
    if (!w?.classList.contains("is-error")) return;
    w.classList.remove("is-error");
    for (const el of w.querySelectorAll(".t-input")) el.classList.remove("is-error");
  };
  return { wrap, show, clear };
}
