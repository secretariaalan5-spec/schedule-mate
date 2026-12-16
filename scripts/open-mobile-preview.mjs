import { existsSync } from "node:fs";
import { spawn } from "node:child_process";

const URL = process.argv[2] || "http://localhost:8080/preview-mobile";

const candidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

const browser = candidates.find((p) => p && existsSync(p));

if (!browser) {
  console.error(
    "Não encontrei Chrome nem Edge nos caminhos padrão. Abra manualmente:\n" +
      `chrome --app=${URL} --window-size=470,920`
  );
  process.exit(1);
}

const child = spawn(
  browser,
  [`--app=${URL}`, "--window-size=470,920", "--new-window"],
  { detached: true, stdio: "ignore" }
);
child.unref();
console.log(`Simulador aberto sem barra de endereço: ${URL}`);
