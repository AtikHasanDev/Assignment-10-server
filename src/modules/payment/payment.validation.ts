import { z } from "zod";
import { transactionId } from "../order/order.validation.js";

export const callback = z.discriminatedUnion("event", [
  z.object({ event: z.enum(["success", "ipn"]), tranId: transactionId, valId: z.string().min(1).max(50) }),
  z.object({ event: z.enum(["fail", "cancel"]), tranId: transactionId, key: z.string().optional() }),
]);

export type Callback = z.infer<typeof callback>;
