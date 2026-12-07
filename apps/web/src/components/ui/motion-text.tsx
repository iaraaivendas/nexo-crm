import { useLayoutEffect, useRef } from "react";
import { cssMs } from "../../lib/motion.ts";

/**
 * Número que muda em silêncio (36-number-subtle-change): só os dígitos que mudaram sobem ou descem.
 */
export function SubtleNumber({
  value,
  text,
  className,
}: {
  value: number;
  text: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef<{ value: number; text: string } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const before = prev.current;
    prev.current = { value, text };
    el.setAttribute("aria-label", text);
    if (!before || before.text === text) {
      el.textContent = text;
      return;
    }
    const sameLength = before.text.length === text.length;
    el.style.setProperty("--subtle-dir", value >= before.value ? "1" : "-1");
    el.classList.remove("is-animating");
    el.replaceChildren();
    [...text].forEach((ch, i) => {
      if (sameLength && before.text[i] === ch) {
        el.append(ch);
        return;
      }
      const slot = document.createElement("span");
      slot.className = "t-subtle-slot";
      if (sameLength) {
        const old = document.createElement("span");
        old.className = "t-subtle-old";
        old.setAttribute("aria-hidden", "true");
        old.textContent = before.text[i] ?? "";
        slot.appendChild(old);
      }
      const fresh = document.createElement("span");
      fresh.className = "t-subtle-new";
      fresh.textContent = ch;
      slot.appendChild(fresh);
      el.appendChild(slot);
    });
    void el.offsetHeight;
    el.classList.add("is-animating");
  }, [value, text]);

  return (
    <span ref={ref} className={className ? `t-subtle-number ${className}` : "t-subtle-number"} />
  );
}

/**
 * Valor que troca no lugar quando o dado por trás muda (34-text-swap-soft):
 * o texto antigo desfoca e sai enquanto o novo entra, e a largura acompanha.
 */
export function SoftText({
  text,
  className,
  align,
}: {
  text: string;
  className?: string;
  align?: "end";
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(null);
  const timer = useRef(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (shown.current === null || shown.current === text) {
      shown.current = text;
      el.textContent = text;
      return;
    }
    const previous = shown.current;
    shown.current = text;
    window.clearTimeout(timer.current);
    const out = document.createElement("span");
    out.className = "t-text-soft-old";
    out.setAttribute("aria-hidden", "true");
    out.textContent = previous;
    const inn = document.createElement("span");
    inn.className = "t-text-soft-new";
    inn.textContent = text;
    const w0 = el.getBoundingClientRect().width;
    el.classList.remove("is-swapping");
    el.replaceChildren(out, inn);
    const w1 = inn.getBoundingClientRect().width;
    el.style.width = `${w0}px`;
    void el.offsetWidth;
    el.classList.add("is-swapping");
    el.style.width = `${w1}px`;
    timer.current = window.setTimeout(
      () => {
        el.classList.remove("is-swapping");
        el.style.removeProperty("width");
        el.textContent = text;
      },
      Math.max(cssMs("--text-soft-dur", 200), cssMs("--text-soft-resize-dur", 240)) + 40,
    );
  }, [text]);

  useLayoutEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <span
      ref={ref}
      className={className ? `t-text-soft ${className}` : "t-text-soft"}
      style={align === "end" ? ({ "--text-soft-align": "end" } as React.CSSProperties) : undefined}
    />
  );
}

/** Texto em andamento com o brilho que varre (15-shimmer-text). */
export function Shimmer({ text, className }: { text: string; className?: string }) {
  return (
    <span className={className ? `t-shimmer ${className}` : "t-shimmer"} data-text={text}>
      {text}
    </span>
  );
}
