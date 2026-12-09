import { Banknote, Megaphone, Phone, Sparkles, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import type { Deal } from "../../features/deals/types.ts";
import { formatMoney, formatPhone } from "../../lib/format.ts";

/** Um campo do card: ícone, rótulo miúdo em caixa-alta e o valor embaixo (padrão do Pipefy). */
function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="kfield">
      <span className="kfield-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="kfield-body">
        <span className="kfield-label">{label}</span>
        <span className="kfield-value">{children}</span>
      </span>
    </div>
  );
}

/** Campos de leitura do card do funil: telefone, valor, procedimento, origem e responsável. */
export function CardFields({ deal }: { deal: Deal }) {
  const proc = typeof deal.fields.procedimento === "string" ? deal.fields.procedimento : "";
  const unit = typeof deal.fields.unidade === "string" ? deal.fields.unidade : "";
  return (
    <div className="kfields">
      {deal.contact.phone ? (
        <Field icon={<Phone />} label="Telefone">
          <span className="num">{formatPhone(deal.contact.phone)}</span>
        </Field>
      ) : null}
      {deal.value !== null ? (
        <Field icon={<Banknote />} label="Valor">
          <span className="num">{formatMoney(deal.value)}</span>
        </Field>
      ) : null}
      {proc ? (
        <Field icon={<Sparkles />} label="Procedimento">
          <span className="kfield-chip">{proc}</span>
          {unit ? <span className="kfield-muted">{unit}</span> : null}
        </Field>
      ) : null}
      {deal.contact.origin ? (
        <Field icon={<Megaphone />} label="Origem">
          {deal.contact.origin}
        </Field>
      ) : null}
      <Field icon={<UserRound />} label="Responsável">
        {deal.assignedTo ? (
          <span className="kfield-chip">{deal.assignedTo.name}</span>
        ) : (
          <span className="kfield-muted">Sem responsável</span>
        )}
      </Field>
    </div>
  );
}
