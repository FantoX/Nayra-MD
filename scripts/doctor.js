import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadEnvironment, readPanelConfig } from "../src/config.js";
import { RuntimeSettings } from "../src/control/settings.js";
import { openStore } from "../src/storage/index.js";
import { ffmpegPath } from "../src/core/ffmpeg.js";
import { localHost } from "../src/web/host.js";

const exec = promisify(execFile);
const checkTool = async (path, arg) => {
  try {
    await exec(path, [arg], {
      timeout: 4000,
      windowsHide: true,
      maxBuffer: 64_000,
    });
    return "available";
  } catch {
    return "unavailable";
  }
};

try {
  loadEnvironment();
  const config = readPanelConfig();
  const report = {
    node: process.version,
    database: { driver: config.dbDriver, state: "unavailable" },
    sessions: [],
  };
  let store;
  try {
    store = await openStore(config);
    const settings = new RuntimeSettings(store, config, process.env);
    await settings.load();
    report.database.state = "reachable";
    const host = await localHost(config.webHost);
    let running = [];
    if (["127.0.0.1", "::1"].includes(host)) {
      try {
        const response = await fetch(
          `http://${host.includes(":") ? "[" + host + "]" : host}:${config.webPort}/api/sessions`,
          {
            headers: { Authorization: "Bearer " + config.adminToken },
            signal: AbortSignal.timeout(2500),
            redirect: "error",
          },
        );
        if (response.ok) running = (await response.json()).sessions ?? [];
      } catch {}
    }
    report.sessions = config.sessions.map((session) => {
      const active = running.find((row) => row.session === session);
      return {
        session,
        state: active?.state ?? "panel unavailable",
        prefix: active?.prefix ?? settings.workerEnv(session).PREFIX ?? "-",
      };
    });
  } catch {
    process.exitCode = 1;
  } finally {
    await store?.close().catch(() => {
      process.exitCode = 1;
    });
  }
  const [ffmpeg, libreOffice] = await Promise.all([
    checkTool(ffmpegPath, "-version"),
    checkTool(
      process.env.LIBREOFFICE_PATH ||
        (process.platform === "win32" ? "soffice.exe" : "soffice"),
      "--version",
    ),
  ]);
  report.optionalTools = { ffmpeg, libreOffice };
  console.log(JSON.stringify(report, null, 2));
} catch {
  console.error(
    `${process.env.BOT_NAME?.trim() || "Nayra"} configuration is invalid. Check .env or run npm run setup.`,
  );
  process.exitCode = 1;
}
