// Synthetic stand-in for `agy`; no account, no network.
import { readFileSync } from "node:fs";
const [mode, ...args] = process.argv.slice(2);
if (args[0] === "--help") console.error(mode === "old" ? "Available subcommands:\n  help  Show help" : "Available subcommands:\n  usage           Show account quota usage");
else if (mode === "old") process.exit(9);
else process.stdout.write(readFileSync(new URL("./agy-usage.synthetic.json", import.meta.url), "utf8"));
