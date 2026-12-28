export type ConnectionStatus = "connected" | "disconnected" | "connecting";

/** Quem entrega o WhatsApp: Evolution (servidor próprio), Uazapi ou a API oficial da Meta. */
export type ConnectionProvider = "evolution" | "uazapi" | "meta";

/** Item de `GET /api/org/connections` */
export interface Connection {
  id: string;
  instanceName: string;
  provider: ConnectionProvider;
  /** E.164, `null` enquanto nunca conectou */
  phone: string | null;
  profileName: string | null;
  status: ConnectionStatus;
  lastEventAt: string | null;
  /** excede o limite do plano atual: só leitura até caber */
  readOnly: boolean;
}

/** `POST /api/org/connections/:id/connect` e `GET /api/org/connections/:id/qr` */
export interface ConnectionQr {
  status: ConnectionStatus;
  /** data URL `data:image/png;base64,...`; `null` quando já conectou */
  qrBase64: string | null;
}
