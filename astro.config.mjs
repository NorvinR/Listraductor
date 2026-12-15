import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import tailwindcss from "@tailwindcss/vite";

// HOST and PORT can be overridden from the environment (see run.cmd / run.sh).
const host = process.env.HOST?.trim() || "127.0.0.1";
const parsedPort = Number(process.env.PORT);
const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 4321;

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  server: { host, port },
  vite: {
    plugins: [tailwindcss()],
  },
});
