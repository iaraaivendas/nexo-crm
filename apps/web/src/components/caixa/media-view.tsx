import { FileText, ImageOff, MapPin, UserRound } from "lucide-react";
import { useState } from "react";
import type { Message } from "../../features/conversations/types.ts";
import { formatBytes, formatDuration } from "../../lib/format.ts";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { TYPE_LABEL } from "./labels.ts";

/** Conteúdo de mídia da bolha: imagem (miniatura e visualização), áudio, vídeo, documento etc. */
export function MediaView({ message, sender }: { message: Message; sender: string }) {
  const [open, setOpen] = useState(false);
  const media = message.media;
  const kind = message.type;

  if (kind === "location" || kind === "contact") {
    const Icon = kind === "location" ? MapPin : UserRound;
    return (
      <span className="media-line">
        <Icon aria-hidden="true" />
        {TYPE_LABEL[kind]}
      </span>
    );
  }
  if (kind === "other") {
    return <span className="media-line muted">Tipo de mensagem que a caixa ainda não mostra.</span>;
  }
  if (!media) return null;
  if (!media.url) {
    return (
      <span className="media-line muted">
        <ImageOff aria-hidden="true" />
        Baixando {TYPE_LABEL[kind].toLowerCase()}…
      </span>
    );
  }

  if (kind === "image" || kind === "sticker") {
    const alt = `${TYPE_LABEL[kind]} enviada por ${sender}`;
    return (
      <>
        <button
          type="button"
          className={kind === "sticker" ? "media-thumb media-thumb--sticker" : "media-thumb"}
          onClick={() => setOpen(true)}
          aria-label={`Ampliar ${TYPE_LABEL[kind].toLowerCase()}`}
        >
          <img src={media.url} alt={alt} loading="lazy" />
        </button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent title={TYPE_LABEL[kind]} wide>
            <img src={media.url} alt={alt} className="media-full" />
            <a href={media.url} download={media.fileName ?? undefined} className="link link--sm">
              Baixar imagem
            </a>
          </DialogContent>
        </Dialog>
      </>
    );
  }
  if (kind === "audio") {
    return (
      <span className="media-audio">
        {/* biome-ignore lint/a11y/useMediaCaption: áudio de WhatsApp não tem legenda */}
        <audio controls preload="none" src={media.url} aria-label={`Áudio enviado por ${sender}`} />
        {media.durationSec ? (
          <span className="num muted">{formatDuration(media.durationSec)}</span>
        ) : null}
      </span>
    );
  }
  if (kind === "video") {
    return (
      // biome-ignore lint/a11y/useMediaCaption: vídeo de WhatsApp não tem legenda
      <video className="media-video" controls preload="metadata" src={media.url} />
    );
  }
  return (
    <a
      className="media-doc"
      href={media.url}
      download={media.fileName ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
    >
      <FileText aria-hidden="true" />
      <span className="media-doc-name">
        <span className="ellipsis">{media.fileName ?? "Documento"}</span>
        <span className="muted num">
          {[formatBytes(media.size), "Baixar"].filter(Boolean).join(" · ")}
        </span>
      </span>
    </a>
  );
}
