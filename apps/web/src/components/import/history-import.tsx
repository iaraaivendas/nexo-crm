import { parseCsvTable, parseWhatsappExport } from "@nexo/shared";
import { Link } from "@tanstack/react-router";
import { Smartphone } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useConnections } from "../../features/connections/api.ts";
import { useHistoryImport, useHistoryPreview } from "../../features/imports/api.ts";
import type { HistoryRequest } from "../../features/imports/types.ts";
import { formatPhone } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import { CfgCard } from "../config/parts.tsx";
import { ContactPicker } from "../contact-picker.tsx";
import { EmptyState, ErrorState, errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { SkeletonLines } from "../ui/reveal.tsx";
import { toast } from "../ui/toast.tsx";
import { FilePick, type PickedFile } from "./file-pick.tsx";
import { DoneBox, ImportNotes, RefusedRows, TotalChips } from "./parts.tsx";
import { joinPt, plural } from "./read-file.ts";
import { UndoDialog } from "./undo-dialog.tsx";

type Format = HistoryRequest["format"];

const FORMATS: { id: Format; label: string; text: string; accept: string }[] = [
  {
    id: "whatsapp",
    label: "Conversa exportada do WhatsApp (.txt)",
    text: "No celular: abra a conversa, toque em Mais › Exportar conversa › Sem mídia.",
    accept: ".txt,text/plain",
  },
  {
    id: "csv",
    label: "Planilha CSV",
    text: "Colunas telefone, data, autor e texto. Serve para o histórico da Ana.",
    accept: ".csv,text/csv,text/plain",
  },
];

const CSV_COLUMNS = ["telefone", "data", "autor", "texto"];
/** Autores que, na planilha, costumam ser o contato (o resto é a clínica). */
const CONTACT_GUESSES = [
  "lead",
  "cliente",
  "contato",
  "contact",
  "user",
  "usuario",
  "humano",
  "human",
  "paciente",
];
const MAX_CONTACT_AUTHORS = 20;
const MAX_AUTHORS_SHOWN = 50;

type Parsed =
  | { ok: false; error: string }
  | { ok: true; authors: { name: string; count: number }[] };

const countAuthors = (names: string[]) => {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count }));
};

function parseFile(format: Format, text: string): Parsed {
  if (format === "whatsapp") {
    const parsed = parseWhatsappExport(text);
    if (!parsed.entries.length)
      return {
        ok: false,
        error:
          "Não encontramos mensagens neste arquivo. Exporte de novo pelo WhatsApp (Exportar conversa › Sem mídia).",
      };
    if (parsed.authors.length > 2)
      return {
        ok: false,
        error: "A conversa tem mais de duas pessoas. Grupos ainda não entram pela importação.",
      };
    const counted = countAuthors(parsed.entries.map((e) => e.author));
    return {
      ok: true,
      authors: parsed.authors.map(
        (a) => counted.find((c) => c.name === a) ?? { name: a, count: 0 },
      ),
    };
  }
  const table = parseCsvTable(text);
  const lower = table.headers.map((h) => h.trim().toLowerCase());
  const missing = CSV_COLUMNS.filter((c) => !lower.includes(c));
  if (missing.length) return { ok: false, error: `Faltam as colunas: ${joinPt(missing)}.` };
  if (!table.rows.length) return { ok: false, error: "A planilha não tem linhas." };
  const at = lower.indexOf("autor");
  const names = table.rows.map((r) => (r.cells[at] ?? "").trim()).filter(Boolean);
  return { ok: true, authors: countAuthors(names).sort((a, b) => b.count - a.count) };
}

export function HistoryImport() {
  const id = useId();
  const connections = useConnections();
  const [format, setFormat] = useState<Format>("whatsapp");
  const [connectionId, setConnectionId] = useState("");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [clinicAuthor, setClinicAuthor] = useState("");
  const [contactId, setContactId] = useState<string | null>(null);
  const [contactAuthors, setContactAuthors] = useState<string[]>([]);
  const preview = useHistoryPreview();
  const apply = useHistoryImport();
  const [undoing, setUndoing] = useState<string | null>(null);

  const parsed = useMemo(() => (file ? parseFile(format, file.text) : null), [file, format]);
  const list = connections.data ?? [];
  const chosen = connectionId || list[0]?.id || "";

  const reset = () => {
    preview.reset();
    apply.reset();
  };
  const startOver = () => {
    reset();
    setFile(null);
    setClinicAuthor("");
    setContactId(null);
    setContactAuthors([]);
  };
  const pickFormat = (f: Format) => {
    startOver();
    setFormat(f);
  };
  const onFile = (f: PickedFile) => {
    startOver();
    setFile(f);
    const p = parseFile(format, f.text);
    if (!p.ok) return;
    if (format === "csv")
      setContactAuthors(
        p.authors.filter((a) => CONTACT_GUESSES.includes(a.name.toLowerCase())).map((a) => a.name),
      );
    else {
      const profile = list.find((c) => c.id === chosen)?.profileName?.toLowerCase();
      const clinic = p.authors.find((a) => a.name.toLowerCase() === profile);
      if (clinic) setClinicAuthor(clinic.name);
    }
  };
  const toggleAuthor = (name: string, on: boolean) => {
    reset();
    setContactAuthors((cur) => (on ? [...cur, name] : cur.filter((n) => n !== name)));
  };

  const authors = parsed?.ok ? parsed.authors : [];
  const orderedContactAuthors = authors
    .map((a) => a.name)
    .filter((n) => contactAuthors.includes(n));
  const tooManyAuthors = orderedContactAuthors.length > MAX_CONTACT_AUTHORS;

  let body: HistoryRequest | null = null;
  if (file && parsed?.ok && chosen) {
    if (format === "whatsapp" && clinicAuthor && contactId)
      body = { format, content: file.text, contactId, connectionId: chosen, clinicAuthor };
    if (format === "csv" && orderedContactAuthors.length && !tooManyAuthors)
      body = {
        format,
        content: file.text,
        connectionId: chosen,
        contactAuthors: orderedContactAuthors,
      };
  }

  const title = "Histórico de conversas";

  if (connections.isLoading)
    return (
      <CfgCard labelledBy={`${id}-titulo`} title={title}>
        <SkeletonLines rows={3} height={44} />
      </CfgCard>
    );
  if (connections.error)
    return (
      <CfgCard labelledBy={`${id}-titulo`} title={title}>
        <ErrorState error={connections.error} onRetry={() => void connections.refetch()} />
      </CfgCard>
    );
  if (!list.length)
    return (
      <CfgCard labelledBy={`${id}-titulo`} title={title}>
        <EmptyState
          icon={Smartphone}
          title="Conecte um número primeiro"
          text="O histórico entra na conversa de um número de WhatsApp da clínica."
          action={
            <Button asChild variant="primary">
              <Link to="/whatsapp/conexoes">Abrir conexões</Link>
            </Button>
          }
        />
      </CfgCard>
    );

  if (apply.data) {
    const t = apply.data.totals;
    const batchId = apply.data.batchId;
    return (
      <CfgCard labelledBy={`${id}-titulo`} title={title}>
        <DoneBox
          actions={
            <>
              <Button onClick={startOver}>Importar outro arquivo</Button>
              {batchId ? (
                <Button variant="ghost" className="btn--danger" onClick={() => setUndoing(batchId)}>
                  Desfazer esta importação
                </Button>
              ) : null}
              <Button asChild variant="ghost">
                <Link to="/caixa">Abrir conversas</Link>
              </Button>
            </>
          }
        >
          <p>
            {plural(t.novas, "mensagem importada", "mensagens importadas")}
            {t.repetidas ? `, ${plural(t.repetidas, "já estava", "já estavam")} no Nexo` : ""}. As
            mensagens entram como lidas e não ficam aguardando resposta.
          </p>
        </DoneBox>
        <UndoDialog batchId={undoing} onClose={() => setUndoing(null)} onUndone={startOver} />
      </CfgCard>
    );
  }

  const totals = preview.data?.totals;

  return (
    <CfgCard
      labelledBy={`${id}-titulo`}
      title={title}
      description="Traga conversas antigas para dentro do Nexo. Até 5 MB por arquivo."
    >
      <fieldset className="role-pick">
        <legend className="field-label">Formato do arquivo</legend>
        {FORMATS.map((f) => (
          <label key={f.id} className={cn("role-opt", format === f.id && "is-picked")}>
            <input
              type="radio"
              name={`${id}-formato`}
              checked={format === f.id}
              aria-labelledby={`${id}-${f.id}-nome`}
              aria-describedby={`${id}-${f.id}-texto`}
              onChange={() => pickFormat(f.id)}
            />
            <span>
              <strong id={`${id}-${f.id}-nome`}>{f.label}</strong>
              <span id={`${id}-${f.id}-texto`} className="muted">
                {f.text}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <Field
        label="Número da clínica"
        htmlFor={`${id}-numero`}
        hint="As mensagens entram na conversa deste número."
      >
        <Select
          id={`${id}-numero`}
          value={chosen}
          onChange={(e) => {
            reset();
            setConnectionId(e.target.value);
          }}
        >
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.profileName ?? c.instanceName}
              {c.phone ? ` · ${formatPhone(c.phone)}` : ""}
            </option>
          ))}
        </Select>
      </Field>

      <FilePick
        key={format}
        accept={FORMATS.find((f) => f.id === format)?.accept ?? ""}
        file={file}
        onFile={onFile}
      />

      {parsed && !parsed.ok ? (
        <p className="field-error" role="alert">
          {parsed.error}
        </p>
      ) : null}

      {parsed?.ok && format === "whatsapp" ? (
        <>
          <fieldset className="role-pick">
            <legend className="field-label">Qual destes nomes é a clínica?</legend>
            {authors.map((a, i) => (
              <label
                key={a.name}
                className={cn("role-opt", clinicAuthor === a.name && "is-picked")}
              >
                <input
                  type="radio"
                  name={`${id}-clinica`}
                  checked={clinicAuthor === a.name}
                  aria-labelledby={`${id}-autor-${i}`}
                  aria-describedby={`${id}-autor-${i}-total`}
                  onChange={() => {
                    reset();
                    setClinicAuthor(a.name);
                  }}
                />
                <span>
                  <strong id={`${id}-autor-${i}`}>{a.name}</strong>
                  <span id={`${id}-autor-${i}-total`} className="muted">
                    {plural(a.count, "mensagem", "mensagens")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="imp-picker">
            <ContactPicker
              label="Contato da conversa"
              value={contactId}
              onPick={(c) => {
                reset();
                setContactId(c.id);
              }}
            />
          </div>
        </>
      ) : null}

      {parsed?.ok && format === "csv" ? (
        <fieldset className="imp-authors">
          <legend className="field-label">Quais autores são o contato?</legend>
          <p className="cfg-note muted">
            As outras linhas entram como enviadas pela clínica. Autor com o nome de um agente de IA
            (ex.: Ana) fica com o agente.
          </p>
          <div className="imp-authors-list">
            {authors.slice(0, MAX_AUTHORS_SHOWN).map((a, i) => (
              <label key={a.name} className="check imp-check">
                <input
                  type="checkbox"
                  checked={contactAuthors.includes(a.name)}
                  aria-labelledby={`${id}-csv-autor-${i}`}
                  onChange={(e) => toggleAuthor(a.name, e.target.checked)}
                />
                <span id={`${id}-csv-autor-${i}`}>{a.name}</span>
                <span className="muted num">{a.count}</span>
              </label>
            ))}
          </div>
          {authors.length > MAX_AUTHORS_SHOWN ? (
            <p className="cfg-note muted">
              A planilha tem {authors.length} autores diferentes; aparecem os {MAX_AUTHORS_SHOWN}{" "}
              mais frequentes.
            </p>
          ) : null}
          {tooManyAuthors ? (
            <p className="field-error" role="alert">
              Marque no máximo {MAX_CONTACT_AUTHORS} autores.
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <div className="imp-actions">
        <Button
          variant={totals ? "secondary" : "primary"}
          disabled={!body || preview.isPending}
          onClick={() => body && preview.mutate(body)}
        >
          Ver prévia
        </Button>
      </div>

      {preview.error ? (
        <p className="field-error" role="alert">
          {errorMessage(preview.error)}
        </p>
      ) : null}

      {preview.data && totals ? (
        <section className="imp-preview" aria-labelledby={`${id}-previa`}>
          <h3 id={`${id}-previa`} className="section-title">
            Prévia
          </h3>
          <TotalChips
            label="Resumo da prévia"
            items={[
              { n: totals.novas, one: "mensagem nova", many: "mensagens novas", tone: "ok" },
              {
                n: totals.repetidas,
                one: "já estava no Nexo",
                many: "já estavam no Nexo",
                tone: "mute",
              },
              {
                n: totals.sistema,
                one: "aviso do sistema ignorado",
                many: "avisos do sistema ignorados",
                tone: "mute",
              },
              {
                n: totals.recusadas,
                one: "linha recusada",
                many: "linhas recusadas",
                tone: "danger",
              },
            ]}
          />
          <p className="muted imp-meta">
            {[
              preview.data.conversations.novas
                ? plural(preview.data.conversations.novas, "conversa nova", "conversas novas")
                : null,
              preview.data.conversations.existentes
                ? plural(
                    preview.data.conversations.existentes,
                    "conversa que já existe",
                    "conversas que já existem",
                  )
                : null,
              preview.data.contactsToCreate
                ? `${plural(preview.data.contactsToCreate, "contato novo", "contatos novos")}, com o telefone no lugar do nome`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <RefusedRows rows={preview.data.refused} />
          {apply.error ? (
            <p className="field-error" role="alert">
              {errorMessage(apply.error)}
            </p>
          ) : null}
          <div className="imp-actions">
            {totals.novas ? (
              <Button
                variant="primary"
                disabled={!body || apply.isPending}
                onClick={() =>
                  body && apply.mutate(body, { onSuccess: () => toast("Histórico importado.") })
                }
              >
                {`Importar ${plural(totals.novas, "mensagem", "mensagens")}`}
              </Button>
            ) : (
              <p className="muted">Nada novo para importar: estas mensagens já estão no Nexo.</p>
            )}
          </div>
        </section>
      ) : null}

      <ImportNotes
        items={[
          "O Nexo lê o arquivo, mostra a prévia e descarta: nenhuma cópia fica guardada.",
          "O histórico entra como já lido: não cria card no Funil, não toca som e não envia WhatsApp.",
          "Importar o mesmo arquivo de novo não duplica nada, nem o que já chegou pelo WhatsApp.",
          "Foto, áudio e documento não vêm na exportação: no lugar aparece “(mídia não incluída na exportação)”.",
        ]}
      />
    </CfgCard>
  );
}
