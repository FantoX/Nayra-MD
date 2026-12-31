import { readdir, readFile, lstat, mkdir } from "node:fs/promises";
import { watch } from "node:fs";
import { EventEmitter } from "node:events";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  digest,
  parsePlugin,
  validateManifest,
  PluginError,
  MAX_PLUGIN_BYTES,
} from "./manifest.js";

import { release, releaseSource, versionPath } from "./releases.js";

export class PluginRegistry extends EventEmitter {
  constructor(roots) {
    super();
    this.roots = roots;
    this.commands = new Map();
    this.plugins = new Map();
    this.loadedHashes = new Map();
    this.watchers = [];
  }
  scan() {
    this.scanQueue = (this.scanQueue ?? Promise.resolve())
      .catch(() => {})
      .then(() => this.read());
    return this.scanQueue;
  }
  async read() {
    const plugins = new Map();
    const commands = new Map();
    for (const root of this.roots) {
      let files;
      try {
        files = await readdir(root, { withFileTypes: true });
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw error;
      }
      const builtin = basename(root) === "builtin";
      const releases = new Map();
      if (!builtin)
        for (const file of files) {
          const match = /^\.release-([a-z][a-z0-9-]{0,47})\.json$/.exec(
            file.name,
          );
          if (match && file.isFile()) {
            const state = await release(root, match[1]);
            if (state) releases.set(match[1], state);
          }
        }
      const candidates = files
        .filter((file) => !releases.has(file.name.split(".")[0]))
        .map((file) => ({ file }));
      for (const [id, state] of releases)
        candidates.push({
          file: {
            name: id + "." + state.active + ".js",
            isDirectory: () => false,
          },
          release: state,
        });
      for (const { file, release: currentRelease } of candidates.sort((a, b) =>
        a.file.name.localeCompare(b.file.name),
      )) {
        if (file.name.startsWith(".")) continue;
        let entry = currentRelease
          ? versionPath(root, file.name.split(".")[0], currentRelease.active)
          : join(root, file.name);
        let manifest;
        let legacy = false;
        let expectedHash;
        if (file.isDirectory()) {
          const manifestPath = join(entry, "plugin.json");
          try {
            const info = await lstat(manifestPath);
            if (!info.isFile() || info.size > 32768)
              throw new PluginError("Invalid legacy metadata.");
          } catch (error) {
            if (error.code === "ENOENT") continue;
            throw error;
          }
          manifest = validateManifest(
            JSON.parse(await readFile(manifestPath, "utf8")),
          );
          if (manifest.id !== file.name)
            throw new PluginError("Plugin filename does not match its name.");
          expectedHash = builtin ? undefined : manifest.sha256;
          legacy = true;
          entry = join(entry, "index.js");
        } else {
          if (!/\.m?js$/.test(file.name)) continue;
          const parts =
            /^([a-z][a-z0-9-]{0,47})(?:\.([a-f0-9]{64}))?\.m?js$/.exec(
              file.name,
            );
          if (!parts) throw new PluginError("Invalid plugin filename.");
          expectedHash = parts[2];
        }
        const info = await lstat(entry);
        if (!info.isFile() || info.size > MAX_PLUGIN_BYTES)
          throw new PluginError(
            "Plugins must be regular JavaScript files up to 1 MiB.",
          );
        const previous = this.plugins.get(
          manifest?.id ?? file.name.split(".")[0],
        );
        const fingerprint = `${info.size}:${info.mtimeMs}:${info.ctimeMs}:${info.ino}`;
        const unchanged =
          previous?.entry === entry && previous.fingerprint === fingerprint;
        const code = unchanged ? null : await readFile(entry, "utf8");
        const hash = unchanged ? previous.hash : digest(code);
        if (
          (expectedHash && expectedHash !== hash) ||
          (legacy && !builtin && !expectedHash)
        )
          throw new PluginError("Plugin integrity mismatch.");
        if (!legacy) {
          manifest = unchanged ? previous.manifest : parsePlugin(code);
          if (file.name.split(".")[0] !== manifest.id)
            throw new PluginError("Plugin filename does not match its name.");
        }
        if (plugins.size >= 512 || plugins.has(manifest.id))
          throw new PluginError(
            "Duplicate plugin name or plugin limit reached.",
          );
        if (!builtin && manifest.id === "core")
          throw new PluginError("The core plugin is reserved.");
        if (
          this.loadedHashes.has(entry) &&
          this.loadedHashes.get(entry) !== hash
        )
          throw Object.assign(
            new PluginError(
              "Use the installer or restart to replace a loaded file in place.",
            ),
            { code: "PLUGIN_RESTART_REQUIRED" },
          );
        const sameVersion = previous?.hash === hash && previous.entry === entry;
        const plugin = {
          manifest,
          entry,
          hash,
          builtin,
          legacy,
          fingerprint,
          source: builtin ? null : await releaseSource(root, manifest.id, hash),
          previousHash: currentRelease?.previous ?? null,
          activation: sameVersion ? previous.activation : Symbol(),
          loaded: sameVersion ? previous.loaded : undefined,
        };
        plugins.set(manifest.id, plugin);
        for (const command of manifest.commands)
          for (const name of [
            command.name,
            ...(command.aliases ?? []),
            ...(command.formerly ?? []),
          ]) {
            if (commands.has(name))
              throw new PluginError(`Command name collision: ${name}.`);
            commands.set(name, { plugin, command });
          }
      }
    }
    this.plugins = plugins;
    this.commands = commands;
    this.emit("change");
    return this.list();
  }
  list() {
    return [...this.plugins.values()].map(
      ({ manifest, loaded, builtin, hash, source, previousHash }) => ({
        id: manifest.id,
        version: manifest.version,
        commands: manifest.commands,
        loaded: Boolean(loaded),
        builtin,
        hash,
        source,
        previousHash,
      }),
    );
  }
  // 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s command names have no dashes. "set-icon" still finds "seticon".
  find(name) {
    return (
      this.commands.get(name) ?? this.commands.get(name?.replaceAll("-", ""))
    );
  }
  isActive(plugin) {
    return (
      this.plugins.get(plugin.manifest.id)?.activation === plugin.activation
    );
  }
  async handler(plugin) {
    if (!plugin.loaded) {
      if (!this.loadedHashes.has(plugin.entry) && this.loadedHashes.size >= 512)
        throw new PluginError(
          "Restart to release previously loaded plugin versions.",
        );
      this.loadedHashes.set(plugin.entry, plugin.hash);
      plugin.loaded = (async () => {
        if (digest(await readFile(plugin.entry, "utf8")) !== plugin.hash)
          throw new PluginError("Plugin changed after registration.");
        const module = await import(pathToFileURL(plugin.entry).href);
        const handler = plugin.legacy ? module.default : module.default?.run;
        if (typeof handler !== "function")
          throw new PluginError("Plugin must provide run(context).");
        return handler.bind(module.default);
      })();
    }
    return plugin.loaded;
  }
  async watch(logger) {
    for (const root of this.roots) {
      await mkdir(root, { recursive: true });
      const watcher = watch(root, { persistent: false }, (_event, filename) => {
        const name = filename?.toString();
        if (name?.startsWith(".") && !/^\.release-[a-z0-9-]+\.json$/.test(name))
          return;
        clearTimeout(this.reloadTimer);
        this.reloadTimer = setTimeout(() => {
          void this.scan().then(
            (plugins) =>
              logger.info?.(
                { pluginCount: plugins.length },
                "plugin_reload_completed",
              ),
            (err) => logger.error({ err }, "plugin_reload_failed"),
          );
        }, 100).unref();
      });
      watcher.on("error", (err) =>
        logger.error({ err }, "plugin_watch_failed"),
      );
      this.watchers.push(watcher);
    }
  }
  close() {
    clearTimeout(this.reloadTimer);
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
  }
}
