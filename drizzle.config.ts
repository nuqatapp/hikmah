// Settings for the tool that writes drizzle/ (the local test database only). Not used by the live database.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./drizzle",
  schema: "./db/schema.ts",
  dialect: "sqlite",
});
