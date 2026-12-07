import type { LimitKey, Plan } from "@nexo/shared";
import type { FastifyError, FastifyInstance } from "fastify";

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: Record<string, unknown>,
  ) {
    super(String(body.error ?? "http_error"));
  }
}

export const NotFound = () => new HttpError(404, { error: "not_found" });
export const Forbidden = (error = "forbidden") => new HttpError(403, { error });
export const Conflict = (error: string, extra: Record<string, unknown> = {}) =>
  new HttpError(409, { error, ...extra });

/** Limite do plano atingido: a tela mostra "Disponível no plano {Nome}". */
export class PlanLimitError extends HttpError {
  constructor(limit: LimitKey, requiredPlan: Plan | null) {
    super(403, { error: "plan_limit", limit, requiredPlan });
  }
}

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.statusCode).send(error.body);
    if ("validation" in error && error.validation) {
      return reply.code(422).send({ error: "validation", issues: error.validation });
    }
    if (error.name === "ZodError") {
      return reply
        .code(422)
        .send({ error: "validation", issues: (error as unknown as { issues: unknown }).issues });
    }
    const status = (error as FastifyError).statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? "internal" : error.message });
  });
}

/** `422 validation` com um problema só, no formato do contrato. */
export const Invalid = (path: string[], message: string) =>
  new HttpError(422, { error: "validation", issues: [{ path, message }] });
