import { useQueryClient } from "@tanstack/react-query";
import { Bot, Paperclip, SendHorizontal, X } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useSendMessage } from "../../features/conversations/api.ts";
import type { ConversationDetail } from "../../features/conversations/types.ts";
import { COARSE, useMedia } from "../../hooks/use-media.ts";
import { apiErrorCode } from "../../lib/api.ts";
import { firstName, formatBytes } from "../../lib/format.ts";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Textarea } from "../ui/input.tsx";
import { toast } from "../ui/toast.tsx";

/** Compositor bloqueado: a equipe responde depois do bastão ou assumindo a conversa. */
export const AI_LOCK_TEXT =
  "Ana está atendendo esta conversa. Para responder agora, clique em “Assumir conversa”.";

const MAX_BYTES = 16 * 1024 * 1024;
const ACCEPT = "image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,application/zip";

/** Rascunhos por conversa: trocar de conversa não perde o que foi escrito. */
const drafts = new Map<string, string>();

export function Composer({ conversation }: { conversation: ConversationDetail }) {
  if (conversation.aiHandling) return <LockedComposer />;
  return <OpenComposer key={conversation.id} conversation={conversation} />;
}

function LockedComposer() {
  return (
    <div className="composer composer--locked">
      <div className="composer-lock" role="note">
        <Bot aria-hidden="true" />
        <p>{AI_LOCK_TEXT}</p>
      </div>
      <div className="composer-row">
        <label className="sr-only" htmlFor="resposta-bloqueada">
          Mensagem
        </label>
        <Textarea
          id="resposta-bloqueada"
          rows={1}
          disabled
          placeholder="Ana está atendendo"
          className="composer-input"
        />
        <Button
          variant="primary"
          size="icon"
          className="composer-btn"
          disabled
          aria-label="Enviar (indisponível enquanto a Ana atende)"
        >
          <SendHorizontal aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function OpenComposer({ conversation }: { conversation: ConversationDetail }) {
  const id = conversation.id;
  const send = useSendMessage(id);
  const qc = useQueryClient();
  const touch = useMedia(COARSE);
  const [text, setText] = useState(() => drafts.get(id) ?? "");
  const [file, setFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const name = firstName(conversation.contact.name);
  // conversa sem conexão (número removido) conta como desconectada
  const disconnected = conversation.connection?.status !== "connected";

  useEffect(() => {
    drafts.set(id, text);
  }, [id, text]);

  // altura acompanha o texto até ~6 linhas
  // biome-ignore lint/correctness/useExhaustiveDependencies: recalcula quando o texto muda
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 156)}px`;
  }, [text]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const body = text.trim();
    if ((!body && !file) || send.isPending) return;
    const sentFile = file;
    setText("");
    setFile(null);
    drafts.delete(id);
    send.mutate(
      { text: body || undefined, file: sentFile ?? undefined },
      {
        onError: (err) => {
          setText(body);
          setFile(sentFile);
          if (apiErrorCode(err) === "ai_handling") {
            toast.error("A Ana está conduzindo esta conversa. Aguarde ela passar o bastão.");
            void qc.invalidateQueries({ queryKey: ["conversation", id] });
            return;
          }
          toast.error(errorMessage(err));
        },
      },
    );
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onPick = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_BYTES) {
      toast.error("O arquivo passa de 16 MB. Escolha um menor.");
      return;
    }
    setFile(f);
    inputRef.current?.focus();
  };

  return (
    <form className="composer" onSubmit={submit} aria-label="Responder">
      {disconnected ? (
        <p className="composer-warn" role="status">
          WhatsApp desconectado: a mensagem fica com falha até a conexão voltar.
        </p>
      ) : null}
      {file ? (
        <div className="composer-file">
          <Paperclip aria-hidden="true" />
          <span className="ellipsis">{file.name}</span>
          <span className="muted num">{formatBytes(file.size)}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setFile(null)}
            aria-label={`Tirar ${file.name}`}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      <div className="composer-row">
        <Button
          variant="ghost"
          size="icon"
          className="composer-btn"
          onClick={() => fileRef.current?.click()}
          aria-label="Anexar imagem ou documento"
        >
          <Paperclip aria-hidden="true" />
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            onPick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <label className="sr-only" htmlFor={fieldId}>
          Mensagem para {name}
        </label>
        <Textarea
          ref={inputRef}
          id={fieldId}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={file ? "Legenda (opcional)" : `Responder para ${name}…`}
          className="composer-input"
          enterKeyHint={touch ? "enter" : "send"}
        />
        <Button
          type="submit"
          variant="primary"
          className="composer-btn composer-send"
          disabled={(!text.trim() && !file) || send.isPending}
        >
          <SendHorizontal aria-hidden="true" />
          <span className="composer-send-label">Enviar</span>
        </Button>
      </div>
      {touch ? null : (
        <span className="composer-hint">Enter envia · Shift+Enter quebra a linha</span>
      )}
    </form>
  );
}
