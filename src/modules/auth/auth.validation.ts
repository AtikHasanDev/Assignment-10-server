import { z } from "zod";

export const districts = [
  "Bagerhat", "Bandarban", "Barguna", "Barishal", "Bhola", "Bogura", "Brahmanbaria",
  "Chandpur", "Chapainawabganj", "Chattogram", "Chuadanga", "Cox's Bazar", "Cumilla",
  "Dhaka", "Dinajpur", "Faridpur", "Feni", "Gaibandha", "Gazipur", "Gopalganj",
  "Habiganj", "Jamalpur", "Jashore", "Jhalakathi", "Jhenaidah", "Joypurhat",
  "Khagrachhari", "Khulna", "Kishoreganj", "Kurigram", "Kushtia", "Lakshmipur",
  "Lalmonirhat", "Madaripur", "Magura", "Manikganj", "Meherpur", "Moulvibazar",
  "Munshiganj", "Mymensingh", "Naogaon", "Narail", "Narayanganj", "Narsingdi",
  "Natore", "Netrokona", "Nilphamari", "Noakhali", "Pabna", "Panchagarh",
  "Patuakhali", "Pirojpur", "Rajbari", "Rajshahi", "Rangamati", "Rangpur",
  "Satkhira", "Shariatpur", "Sherpur", "Sirajganj", "Sunamganj", "Sylhet",
  "Tangail", "Thakurgaon",
] as const;

export const password = z.string().min(6).max(128).regex(/[a-z]/).regex(/[A-Z]/);

export const registration = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email(),
  password,
  phone: z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/),
  district: z.enum(districts),
  role: z.unknown().transform(value => value === "operator" ? "operator" : "user"),
  farmName: z.string().trim().max(120).optional(),
  address: z.string().trim().max(500).optional(),
  image: z.url({ protocol: /^https?$/ }).optional(),
  rememberMe: z.boolean().optional(),
  callbackURL: z.string().optional(),
}).refine(data => data.role !== "operator" || !!data.farmName, {
  path: ["farmName"], message: "Farm name is required for operators",
});
