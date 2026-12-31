import {
  mkdir,
  readFile,
  readdir,
  lstat,
  writeFile,
  rename,
  unlink,
  link,
  rm,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  digest,
  parsePlugin,
  validPluginId,
  PluginError,
  MAX_PLUGIN_BYTES,
} from "./manifest.js";
import { PluginRegistry } from "./registry.js";
import { pluginSource, downloadText, publicUrl } from "./download.js";
import {
  atomic,
  readVersion,
  release,
  releasePath,
  saveSource,
  versionPath,
  withReleaseLock,
} from "./releases.js";

export async function installPlugin(
  source,
  {
    root = resolve("plugins/installed"),
    builtin = resolve("plugins/builtin"),
    registry = new PluginRegistry([builtin, root]),
    sha256,
    signal,
    allowLocal = true,
    requestText = downloadText,
  } = {},
) {
  signal?.throwIfAborted();
  if (typeof source !== "string" || !source)
    throw new PluginError("Provide a plugin URL or local JavaScript file.");
  if (sha256 !== undefined && !/^[a-f0-9]{64}$/i.test(sha256))
    throw new PluginError("SHA-256 must contain 64 hexadecimal characters.");
  let code;
  if (/^https?:\/\//i.test(source))
    code = await pluginSource(source, { requestText, signal });
  else {
    if (!allowLocal)
      throw new PluginError(
        "Runtime installation requires a public HTTPS URL.",
      );
    const file = resolve(source);
    const info = await lstat(file);
    if (
      !info.isFile() ||
      info.size > MAX_PLUGIN_BYTES ||
      !/\.m?js$/i.test(file)
    )
      throw new PluginError("Choose a regular JavaScript file up to 1 MiB.");
    code = await readFile(file, "utf8");
  }
  const hash = digest(code);
  if (sha256 && hash !== sha256.toLowerCase())
    throw new PluginError("Plugin checksum mismatch.");
  const manifest = parsePlugin(code);
  await registry.scan();
  if (manifest.id === "core" || registry.plugins.has(manifest.id))
    throw new PluginError(
      "Plugin already exists or is built in. Uninstall it before installing an update.",
    );
  for (const command of manifest.commands)
    for (const name of [command.name, ...(command.aliases ?? [])])
      if (registry.find(name))
        throw new PluginError(`Command name collision: ${name}.`);
  if (registry.plugins.size >= 512)
    throw new PluginError("Plugin limit reached.");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const staging = join(root, `.install-${randomUUID()}.js`);
  const target = join(root, `${manifest.id}.${hash}.js`);
  if (registry.loadedHashes.size >= 512 && !registry.loadedHashes.has(target))
    throw new PluginError("Restart before loading more plugin versions.");
  let published = false;
  try {
    await writeFile(staging, code, { flag: "wx", mode: 0o600 });
    signal?.throwIfAborted();
    await link(staging, target);
    published = true;
    if (/^https:/i.test(source))
      await saveSource(root, manifest.id, hash, source);
    await registry.scan();
    return manifest.id;
  } catch (error) {
    if (published) {
      await unlink(target);
      await registry.scan().catch(() => {});
    }
    throw error;
  } finally {
    await unlink(staging).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

export async function uninstallPlugin(
  id,
  { root = resolve("plugins/installed"), registry, signal } = {},
) {
  signal?.throwIfAborted();
  id = typeof id === "string" ? id.replace(/\.m?js$/i, "") : id;
  if (!validPluginId(id))
    throw new PluginError("Provide the installed plugin name.");
  await registry.scan();
  const plugin = registry.plugins.get(id);
  if (!plugin) throw new PluginError("Plugin is not installed.");
  if (plugin.builtin)
    throw new PluginError("Built-in plugins cannot be uninstalled.");
  const current = await release(root, id);
  if (current) {
    const original = (await readdir(root)).filter(
      (file) =>
        file === id + ".js" ||
        file === id + ".mjs" ||
        (file.startsWith(id + ".") && /\.(?:js|mjs)$/.test(file)),
    );
    const hidden = [];
    try {
      for (const name of original) {
        const from = join(root, name),
          to = join(root, ".uninstall-" + randomUUID());
        await rename(from, to);
        hidden.push([from, to]);
      }
      signal?.throwIfAborted();
      await unlink(releasePath(root, id));
      await registry.scan();
    } catch (error) {
      for (const [from, to] of hidden.reverse()) await rename(to, from);
      await atomic(releasePath(root, id), JSON.stringify(current));
      throw error;
    }
    for (const [, to] of hidden) await unlink(to);
    for (const hash of [current.active, current.previous].filter(Boolean))
      await unlink(versionPath(root, id, hash)).catch(() => {});
    return id;
  }
  const target = resolve(plugin.legacy ? dirname(plugin.entry) : plugin.entry);
  if (dirname(target) !== resolve(root))
    throw new PluginError("Invalid installed plugin path.");
  const tombstone = join(root, `.uninstall-${randomUUID()}`);
  signal?.throwIfAborted();
  await rename(target, tombstone);
  try {
    await registry.scan();
  } catch (error) {
    await rename(tombstone, target);
    throw error;
  }
  await rm(tombstone, { recursive: plugin.legacy, force: true });
  return id;
}

export class PluginManager {
  constructor({
    registry,
    root = resolve("plugins/installed"),
    githubUser = "FantoX",
    requestText = downloadText,
    now = Date.now,
  }) {
    Object.assign(this, { registry, root, githubUser, requestText, now });
  }
  mutate(task) {
    const result = (this.pending ?? Promise.resolve())
      .catch(() => {})
      .then(task);
    this.pending = result.catch(() => {});
    return result;
  }
  install(source, options = {}) {
    return this.mutate(() =>
      installPlugin(source, {
        root: this.root,
        registry: this.registry,
        requestText: this.requestText,
        ...options,
      }),
    );
  }
  uninstall(id, { signal } = {}) {
    return this.mutate(() =>
      withReleaseLock(
        this.root,
        typeof id === "string" ? id.replace(/\.m?js$/i, "") : id,
        () =>
          uninstallPlugin(id, {
            root: this.root,
            registry: this.registry,
            signal,
          }),
      ),
    );
  }
  verifyCandidate(id, manifest) {
    const current = this.registry.plugins.get(id);
    if (!current || current.builtin || current.legacy)
      throw new PluginError("Updates require an installed single-file plugin.");
    if (manifest.id !== id)
      throw new PluginError("The downloaded plugin name does not match.");
    for (const command of manifest.commands)
      for (const name of [command.name, ...(command.aliases ?? [])]) {
        const occupied = this.registry.find(name);
        if (occupied && occupied.plugin.manifest.id !== id)
          throw new PluginError(`Command name collision: ${name}.`);
      }
    return current;
  }
  async preview(id, source, { signal } = {}) {
    if (!validPluginId(id))
      throw new PluginError("Provide an installed plugin name.");
    const url = publicUrl(source);
    const code = await pluginSource(url.href, {
      requestText: this.requestText,
      signal,
    });
    const manifest = parsePlugin(code);
    await this.registry.scan();
    const current = this.verifyCandidate(id, manifest);
    return {
      id,
      version: manifest.version,
      hash: digest(code),
      base: current.hash,
      commands: manifest.commands.map((command) => command.name),
    };
  }
  async update(id, source, { sha256, base, signal } = {}) {
    if (
      !/^[a-f0-9]{64}$/.test(sha256 ?? "") ||
      !/^[a-f0-9]{64}$/.test(base ?? "")
    )
      throw new PluginError("Preview the update and supply both checksums.");
    const url = publicUrl(source);
    const code = await pluginSource(url.href, {
      requestText: this.requestText,
      signal,
    });
    if (digest(code) !== sha256)
      throw new PluginError("Plugin checksum changed since preview.");
    return this.mutate(() =>
      withReleaseLock(this.root, id, async () => {
        await this.registry.scan();
        const current = this.verifyCandidate(id, parsePlugin(code));
        if (current.hash !== base || sha256 === base)
          throw new PluginError("The plugin changed or is already up to date.");
        await saveSource(this.root, id, sha256, url.href);
        return this.activate(id, current, sha256, code, signal);
      }),
    );
  }
  rollback(id, { signal } = {}) {
    return this.mutate(() =>
      withReleaseLock(this.root, id, async () => {
        const state = await release(this.root, id);
        if (!state?.previous)
          throw new PluginError(
            "There is no previous release for this plugin.",
          );
        const code = await readVersion(
          versionPath(this.root, id, state.previous),
          state.previous,
        );
        await this.registry.scan();
        const current = this.verifyCandidate(id, parsePlugin(code));
        return this.activate(id, current, state.previous, code, signal);
      }),
    );
  }
  async activate(id, current, hash, code, signal) {
    const prior = await release(this.root, id);
    const target = versionPath(this.root, id, hash);
    if (
      this.registry.loadedHashes.size >= 512 &&
      !this.registry.loadedHashes.has(target)
    )
      throw new PluginError("Restart before loading more plugin versions.");
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    if (!prior)
      await atomic(
        versionPath(this.root, id, current.hash),
        await readVersion(current.entry, current.hash),
      );
    await atomic(target, code);
    signal?.throwIfAborted();
    const pointer = releasePath(this.root, id);
    await atomic(
      pointer,
      JSON.stringify({ active: hash, previous: current.hash }),
    );
    try {
      await this.registry.scan();
    } catch (error) {
      if (prior) await atomic(pointer, JSON.stringify(prior));
      else await unlink(pointer);
      await this.registry.scan().catch(() => {});
      throw error;
    }
    if (prior?.previous && prior.previous !== hash)
      await unlink(versionPath(this.root, id, prior.previous)).catch(() => {});
    return { id, hash, previousHash: current.hash };
  }
  async official({ signal } = {}) {
    if (this.catalog?.expires > this.now()) return this.catalog.value;
    if (this.loading) return this.loading;
    this.loading = this.fetchOfficial(signal)
      .then((value) => {
        this.catalog = { value, expires: this.now() + 300_000 };
        return value;
      })
      .finally(() => {
        this.loading = null;
      });
    return this.loading;
  }
  async fetchOfficial(signal) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(this.githubUser))
      throw new PluginError("Invalid official GitHub account.");
    const plugins = [];
    for (let page = 1; page <= 5; page++) {
      let gists;
      try {
        gists = JSON.parse(
          await this.requestText(
            `https://api.github.com/users/${this.githubUser}/gists?per_page=100&page=${page}`,
            { signal, maxBytes: 2_100_000 },
          ),
        );
      } catch (error) {
        if (error instanceof PluginError) throw error;
        throw new PluginError("Could not read the official plugin list.");
      }
      if (!Array.isArray(gists))
        throw new PluginError("Invalid official plugin list response.");
      for (const gist of gists) {
        if (
          gist.owner?.login?.toLowerCase() !== this.githubUser.toLowerCase() ||
          gist.public !== true
        )
          continue;
        for (const file of Object.values(gist.files ?? {})) {
          if (
            !/\.m?js$/i.test(file.filename ?? "") ||
            (!/\bnayra\b/i.test(gist.description ?? "") &&
              !/\.𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟\.m?js$/i.test(file.filename)) ||
            file.size > MAX_PLUGIN_BYTES ||
            typeof file.raw_url !== "string" ||
            file.raw_url.length > 2048
          )
            continue;
          let url;
          try {
            url = new URL(file.raw_url);
          } catch {
            continue;
          }
          if (
            url.protocol !== "https:" ||
            url.hostname !== "gist.githubusercontent.com" ||
            url.pathname.split("/")[1]?.toLowerCase() !==
              this.githubUser.toLowerCase() ||
            url.username ||
            url.password
          )
            continue;
          plugins.push({
            name: file.filename,
            description: (gist.description ?? "").slice(0, 120),
            url: url.href,
          });
          if (plugins.length >= 512) return { owner: this.githubUser, plugins };
        }
      }
      if (gists.length < 100) break;
    }
    return { owner: this.githubUser, plugins };
  }
}
