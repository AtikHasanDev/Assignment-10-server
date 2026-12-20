import "dotenv/config";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 5000);
const app = createApp(process.env.CLIENT_URL ?? "http://localhost:3000");

app.listen(port, () => {
  console.log(`KrishiHaat API listening on port ${port}`);
});
