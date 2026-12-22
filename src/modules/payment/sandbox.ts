import { z } from "zod";
import type { AuthConfig } from "../../config/auth.js";
import { AppError } from "../../middlewares/error-handler.js";
import type { Checkout } from "../order/order.model.js";

const sandbox = "https://sandbox.sslcommerz.com";
const invalid = () => new AppError(502, "Sandbox payment could not be verified");

async function request(url: URL, body?: URLSearchParams) {
  try {
    const response = await fetch(url, {
      method: body ? "POST" : "GET", body, redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw invalid();
    return await response.json() as unknown;
  } catch {
    // Never propagate provider errors containing request URLs or credentials.
    throw invalid();
  }
}

export function gateway(config: AuthConfig) {
  const { SSLCOMMERZ_STORE_ID: store_id, SSLCOMMERZ_STORE_PASSWORD: store_passwd,
    PAYMENT_SERVER_URL: origin } = config;
  if (!store_id || !store_passwd || !origin) throw new AppError(503, "Sandbox checkout is not configured");
  const credentials = { store_id, store_passwd };
  return {
    async start(order: Checkout) {
      if (!order.deliveryPostcode) throw new AppError(400, "Delivery postcode is required");
      const callback = origin + "/api/payment/";
      const suffix = "?key=" + order.callbackKey;
      const body = new URLSearchParams({
        ...credentials, tran_id: order.tranId, total_amount: order.totalAmount.toFixed(2), currency: "BDT",
        success_url: callback + "success", fail_url: callback + "fail" + suffix,
        cancel_url: callback + "cancel" + suffix, ipn_url: callback + "ipn",
        cus_name: order.buyerName, cus_email: order.buyerEmail, cus_phone: order.buyerPhone,
        cus_add1: order.deliveryAddress, cus_city: order.deliveryDistrict, cus_postcode: order.deliveryPostcode, cus_country: "Bangladesh",
        shipping_method: "YES", num_of_item: "1", ship_name: order.buyerName,
        ship_add1: order.deliveryAddress, ship_city: order.deliveryDistrict, ship_postcode: order.deliveryPostcode, ship_country: "Bangladesh",
        product_name: order.cropName, product_category: "Agriculture", product_profile: "general",
      });
      const response = await request(new URL("/gwprocess/v4/api.php", sandbox), body);
      const result = z.object({ status: z.literal("SUCCESS"), GatewayPageURL: z.url() }).safeParse(response);
      if (!result.success) throw invalid();
      const url = new URL(result.data.GatewayPageURL);
      if (url.origin !== sandbox || url.username || url.password) throw invalid();
      return url.href;
    },
    async validate(order: Checkout, valId: string) {
      const url = new URL("/validator/api/validationserverAPI.php", sandbox);
      url.search = new URLSearchParams({ ...credentials, val_id: valId, format: "json" }).toString();
      const result = z.object({
        status: z.enum(["VALID", "VALIDATED"]), currency: z.literal("BDT"),
        tran_id: z.literal(order.tranId), val_id: z.literal(valId),
        amount: z.union([z.number(), z.string().regex(/^\d+(\.\d{1,2})?$/)]),
        card_type: z.string().optional(),
      }).safeParse(await request(url));
      if (!result.success || Number(result.data.amount) !== order.totalAmount) throw invalid();
      return { valId, cardType: result.data.card_type };
    },
  };
}
