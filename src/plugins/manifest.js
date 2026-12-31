import { createHash } from "node:crypto";
import { parse } from "acorn";

export const digest = (content) =>
  createHash("sha256").update(content).digest("hex");
export const validPluginId = (value) =>
  typeof value === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(value);
export class PluginError extends Error {
  name = "PluginError";
}
export const MAX_PLUGIN_BYTES = 1_048_576;
// Commands only 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods can use. The bot's owners are mods like any
// other; plugins written before that may still say `ownerOnly`.
export const modsOnly = (command) =>
  Boolean(command.moderatorOnly || command.ownerOnly);

export function validateManifest(manifest) {
  if (
    !manifest ||
    !validPluginId(manifest.id) ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version ?? "") ||
    manifest.apiVersion !== 1
  )
    throw new PluginError("Invalid plugin name, version or apiVersion.");
  if (
    !Array.isArray(manifest.commands) ||
    !manifest.commands.length ||
    manifest.commands.length > 128
  )
    throw new PluginError("Plugins require 1–128 commands.");
  const names = new Set();
  for (const command of manifest.commands) {
    if (
      !command ||
      !Array.isArray(command.aliases ?? []) ||
      typeof command.description !== "string" ||
      command.description.length > 200 ||
      command.aliases?.length > 16
    )
      throw new PluginError("Invalid command metadata.");
    for (const flag of [
      "ownerOnly",
      "moderatorOnly",
      "groupOnly",
      "listed",
      "quoteInput",
    ])
      if (command[flag] !== undefined && typeof command[flag] !== "boolean")
        throw new PluginError(`Invalid ${flag}.`);
    for (const field of ["usage", "see"])
      if (
        command[field] !== undefined &&
        (typeof command[field] !== "string" ||
          !command[field] ||
          command[field].length > 120)
      )
        throw new PluginError(`Invalid ${field}.`);
    for (const field of ["requires", "formerly"])
      if (
        command[field] !== undefined &&
        (!Array.isArray(command[field]) ||
          command[field].length > 8 ||
          command[field].some(
            (value) => typeof value !== "string" || value.length > 64,
          ))
      )
        throw new PluginError(`Invalid ${field}.`);
    for (const name of [
      command.name,
      ...(command.aliases ?? []),
      ...(command.formerly ?? []),
    ]) {
      if (
        typeof name !== "string" ||
        !/^[a-z][a-z0-9-]{0,31}$/.test(name) ||
        names.has(name)
      )
        throw new PluginError("Invalid or duplicate command name.");
      names.add(name);
    }
  }
  return manifest;
}

function literal(node) {
  if (
    node?.type === "Literal" &&
    ["string", "number", "boolean"].includes(typeof node.value)
  )
    return node.value;
  if (node?.type === "ArrayExpression") return node.elements.map(literal);
  if (node?.type === "ObjectExpression")
    return Object.fromEntries(
      node.properties.map((property) => {
        if (
          property.type !== "Property" ||
          property.computed ||
          property.kind !== "init" ||
          property.method
        )
          throw new PluginError("Plugin metadata must use literal values.");
        return [
          property.key.name ?? property.key.value,
          literal(property.value),
        ];
      }),
    );
  throw new PluginError(
    "Plugin metadata must use literal values; keep executable code inside run().",
  );
}

export function parsePlugin(code) {
  if (typeof code !== "string" || Buffer.byteLength(code) > MAX_PLUGIN_BYTES)
    throw new PluginError("Plugin exceeds the 1 MiB limit.");
  let tree;
  try {
    tree = parse(code, { ecmaVersion: "latest", sourceType: "module" });
  } catch (error) {
    throw new PluginError(
      `Invalid JavaScript at line ${error.loc?.line ?? "?"}. Use a raw JavaScript URL.`,
    );
  }
  const exported = tree.body.find(
    (node) => node.type === "ExportDefaultDeclaration",
  )?.declaration;
  if (exported?.type !== "ObjectExpression")
    throw new PluginError(
      "Export one default plugin object with name, commands and run().",
    );
  const metadata = {};
  let run = false;
  for (const property of exported.properties) {
    if (
      property.type !== "Property" ||
      property.computed ||
      property.kind !== "init"
    )
      throw new PluginError(
        "The default plugin object must use explicit properties.",
      );
    const key = property.key.name ?? property.key.value;
    if (key === "run") {
      if (
        run ||
        property.value.generator ||
        !["FunctionExpression", "ArrowFunctionExpression"].includes(
          property.value.type,
        )
      )
        throw new PluginError("Plugin run must be a function.");
      run = true;
    } else if (
      [
        "name",
        "id",
        "version",
        "apiVersion",
        "commands",
        "description",
        "ownerOnly",
        "moderatorOnly",
        "groupOnly",
      ].includes(key)
    ) {
      if (Object.hasOwn(metadata, key))
        throw new PluginError("Duplicate plugin metadata.");
      metadata[key] = literal(property.value);
    }
  }
  if (!run) throw new PluginError("Plugin must provide run(context).");
  const manifest = {
    id: metadata.id ?? metadata.name,
    version: metadata.version ?? "1.0.0",
    apiVersion: metadata.apiVersion ?? 1,
    commands: Array.isArray(metadata.commands)
      ? metadata.commands.map((command) => ({
          description: metadata.description ?? "",
          ownerOnly: metadata.ownerOnly ?? false,
          moderatorOnly: metadata.moderatorOnly ?? false,
          groupOnly: metadata.groupOnly ?? false,
          ...(typeof command === "string" ? { name: command } : command),
        }))
      : metadata.commands,
  };
  return validateManifest(manifest);
}
