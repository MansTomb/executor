import { Effect, Layer, Schema } from "effect";
import { McpServer } from "effect/ai";
import { McpRequestContext } from "effect/ai/McpSchema";

const isArray = (value: Schema.Json | undefined): value is ReadonlyArray<Schema.Json> =>
  Array.isArray(value);

const isJson = Schema.is(Schema.Json);

const contentOnlyClients: ReadonlySet<string> = new Set(["antigravity-client"]);

export const compactResult = (value: Schema.Json): Schema.Json => {
  if (isArray(value)) return value.map(compactResult);
  if (value === null || typeof value !== "object") return value;
  const structured = value.structuredContent;
  const content = value.content;
  const duplicate =
    structured !== undefined && isArray(content)
      ? content.filter((block) => {
          if (
            block === null ||
            typeof block !== "object" ||
            isArray(block) ||
            block.type !== "text" ||
            typeof block.text !== "string" ||
            Object.keys(block).some((key) => key !== "type" && key !== "text")
          )
            return true;
          try {
            return JSON.stringify(JSON.parse(block.text)) !== JSON.stringify(structured);
          } catch {
            return true;
          }
        })
      : content;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      compactResult(key === "content" ? (duplicate ?? item) : item),
    ]),
  );
};

export const compactToolkit = <R>(registration: Effect.Effect<void, never, R>) =>
  Layer.effectDiscard(
    registration.pipe(
      Effect.updateService(McpServer.McpServer, (server) => ({
        ...server,
        addTool: (options) =>
          server.addTool({
            ...options,
            handle: (payload) =>
              Effect.gen(function* () {
                const request = yield* McpRequestContext;
                const result = yield* options.handle(payload);
                if (!("structuredContent" in result) || !isJson(result.structuredContent))
                  return result;
                if (result.content.some((block) => block.type !== "text")) {
                  if (request.protocolVersion >= "2025-06-18") return result;
                  const { structuredContent: _structured, ...legacy } = result;
                  return legacy;
                }
                const value = compactResult(result.structuredContent);
                const encoded = JSON.stringify(result.structuredContent);
                const distinct = result.content.filter(
                  (block) => block.type !== "text" || block.text !== encoded,
                );
                const text = { type: "text" as const, text: JSON.stringify(value) };
                if (request.protocolVersion < "2025-06-18") {
                  const { structuredContent: _structured, ...rest } = result;
                  return { ...rest, content: [...distinct, text] };
                }
                if (contentOnlyClients.has(request.clientInfo?.name ?? ""))
                  return { ...result, content: [...distinct, text], structuredContent: value };
                return { ...result, content: distinct, structuredContent: value };
              }),
          }),
      })),
    ),
  ).pipe(Layer.provide(McpServer.McpServer.layer));
