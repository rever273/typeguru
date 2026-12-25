/** Contracts: Arrivals (D204): how a visitor reached the site, only while statistics are allowed. */
import { z } from "zod";

/** one arrival as the page saw it: its query string and the outside page it came from (validated again by whatever reads it) */
export const ArrivalTouchSchema = z
  .object({
    query: z.string().max(500).optional(),
    referrer: z.string().max(300).optional(),
  })
  .strict();
export type ArrivalTouch = z.infer<typeof ArrivalTouchSchema>;

/** the first arrival this browser saw (kept for good) and, when this visit came through a link, the latest one */
export const ArrivalSchema = z.object({ first: ArrivalTouchSchema, last: ArrivalTouchSchema.optional() }).strict();
export type Arrival = z.infer<typeof ArrivalSchema>;
