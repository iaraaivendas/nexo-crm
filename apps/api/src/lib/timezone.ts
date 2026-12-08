import { z } from "zod";

/** Fuso IANA que o Node conhece (ex.: America/Sao_Paulo). */
export const timezoneSchema = z
  .string()
  .trim()
  .refine((tz) => tz === "UTC" || Intl.supportedValuesOf("timeZone").includes(tz), "fuso inválido");
