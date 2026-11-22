import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const argumentsFromCommand = process.argv.slice(2);
const selectedFiles = argumentsFromCommand.filter((argument) => !argument.startsWith("--") && argument.endsWith(".test.mjs"));
const runnerOptions = argumentsFromCommand.filter((argument) => !selectedFiles.includes(argument));
const testFiles = selectedFiles.length
  ? selectedFiles.map((path) => resolve(root, path))
  : readdirSync(resolve(root, "tests")).filter((name) => name.endsWith(".test.mjs")).sort().map((name) => resolve(root, "tests", name));

// Put options before file names: Node treats trailing options as test arguments.
// Discover files here rather than relying on platform-specific shell globbing.
const result = spawnSync(process.execPath, [
  "--import", "tsx",
  "--import", new URL("../tests/setup.mjs", import.meta.url).href,
  "--experimental-test-module-mocks",
  "--test-coverage-include=src/**",
  "--test-coverage-exclude=src/generated/**",
  ...runnerOptions,
  "--test",
  ...testFiles,
], { cwd: root, stdio: "inherit" });

if (result.error) console.error("Unable to start the test runner:", result.error.message);
process.exitCode = result.status ?? 1;