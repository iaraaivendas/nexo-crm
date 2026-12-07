import { cloneElement, type ReactElement, useId, useRef } from "react";
import { cn } from "../../lib/utils.ts";

type TriggerProps = {
  onPointerEnter?: (e: React.PointerEvent) => void;
  onFocus?: (e: React.FocusEvent) => void;
  onBlur?: (e: React.FocusEvent) => void;
  "aria-describedby"?: string;
};

/**
 * Dica de ícone (17-tooltip): aparece com atraso curto e some na hora.
 * Envolve um único gatilho; `below` abre embaixo (para ícones no topo da tela).
 */
export function Tooltip({
  label,
  children,
  below = false,
}: {
  label: string;
  children: ReactElement<TriggerProps>;
  below?: boolean;
}) {
  const id = useId();
  const groupRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  const hide = () => {
    const tip = tipRef.current;
    if (!tip) return;
    tip.setAttribute("data-show", "false");
    tip.setAttribute("aria-hidden", "true");
  };

  const place = (trigger: Element) => {
    const tip = tipRef.current;
    const text = textRef.current;
    const group = groupRef.current;
    if (!tip || !text || !group) return;
    const showing = tip.getAttribute("data-show") === "true";
    text.textContent = label;
    const cs = getComputedStyle(tip);
    const width = Math.ceil(
      text.scrollWidth + Number.parseFloat(cs.paddingLeft) + Number.parseFloat(cs.paddingRight),
    );
    const g = group.getBoundingClientRect();
    const r = trigger.getBoundingClientRect();
    let x = r.left - g.left + r.width / 2 - width / 2;
    // mantém a dica dentro da tela
    const minX = 8 - g.left;
    const maxX = window.innerWidth - 8 - width - g.left;
    x = Math.max(minX, Math.min(maxX, x));
    if (!showing) {
      tip.style.transition = "none";
      tip.style.width = `${width}px`;
      tip.style.setProperty("--tt-x", `${x}px`);
      void tip.offsetWidth;
      tip.style.transition = "";
    } else {
      tip.style.width = `${width}px`;
      tip.style.setProperty("--tt-x", `${x}px`);
    }
    tip.setAttribute("data-show", "true");
    tip.setAttribute("aria-hidden", "false");
  };

  const trigger = cloneElement(children, {
    onPointerEnter: (e: React.PointerEvent) => {
      children.props.onPointerEnter?.(e);
      if (e.pointerType === "mouse") place(e.currentTarget);
    },
    onFocus: (e: React.FocusEvent) => {
      children.props.onFocus?.(e);
      if ((e.target as HTMLElement).matches(":focus-visible")) place(e.currentTarget);
    },
    onBlur: (e: React.FocusEvent) => {
      children.props.onBlur?.(e);
      hide();
    },
    "aria-describedby": id,
  });

  return (
    <span ref={groupRef} className="t-tt-group" onPointerLeave={hide}>
      {trigger}
      <span
        ref={tipRef}
        className={cn("t-tt", below && "t-tt--below")}
        id={id}
        role="tooltip"
        aria-hidden="true"
        data-show="false"
      >
        <span ref={textRef} className="t-tt-text">
          {label}
        </span>
      </span>
    </span>
  );
}
