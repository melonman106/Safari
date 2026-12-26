import { Chemical } from "chemicaljs";

const port = Number(process.env.PORT) || 3000;

const server = new Chemical({
  port,
  staticDir: "dist",
  spaMode: true,
});

await server.start();
console.log(`Safari proxy running at http://localhost:${port}`);
