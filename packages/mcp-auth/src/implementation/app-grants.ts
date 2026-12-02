import type { BetterAuthPlugin, GenericEndpointContext } from "@better-auth/core";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { Effect, Option, Schema } from "effect";
import { Base64Url } from "effect/encoding";
import { authCall, runAuth } from "./auth-call.ts";
import { consentGrant } from "./oauth.ts";
import { GrantId, grantTarget, type McpApp, type ResourceOrigins } from "../contracts/grant.ts";

export interface AppGrantOptions {
  readonly resourceOrigins: ResourceOrigins;
  readonly bindAppGrant: (input: {
    readonly grant: GrantId;
    readonly app: McpApp;
    readonly organization: string;
  }) => Promise<boolean>;
  readonly appGrant: (
    grant: GrantId,
  ) => Promise<{ readonly app: McpApp; readonly live: boolean } | undefined>;
}

const ConsentRequest = Schema.Struct({ accept: Schema.Literal(true), oauth_query: Schema.String });
const TokenRequest = Schema.Union([
  Schema.Struct({
    grant_type: Schema.Literal("refresh_token"),
    refresh_token: Schema.NonEmptyString,
  }),
  Schema.Struct({ grant_type: Schema.Literal("authorization_code"), code: Schema.NonEmptyString }),
]);
const Listed = Schema.Array(Schema.String);
const GrantRow = Schema.Struct({ resource: Schema.NonEmptyString });
const TokenRow = Schema.Struct({
  referenceId: GrantId,
  resources: Schema.optional(Schema.NullOr(Schema.Unknown)),
});
const VerificationRow = Schema.Struct({ value: Schema.String });
const CodeValue = Schema.fromJsonString(
  Schema.Struct({
    referenceId: Schema.optional(GrantId),
    resource: Schema.optional(Schema.Unknown),
    query: Schema.Struct({ resource: Schema.optional(Schema.Unknown) }),
  }),
);
const resourcesOf = (value: unknown): ReadonlyArray<string> =>
  typeof value === "string"
    ? Option.getOrElse(Schema.decodeUnknownOption(Schema.fromJsonString(Listed))(value), () => [
        value,
      ])
    : Option.getOrElse(Schema.decodeUnknownOption(Listed)(value), () => []);

const unavailable = () => new APIError("SERVICE_UNAVAILABLE");
const calling = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: unavailable });

const revoke = (ctx: GenericEndpointContext, grant: GrantId) =>
  Effect.gen(function* () {
    yield* authCall(() =>
      ctx.context.adapter.update({
        model: "mcpGrant",
        where: [{ field: "id", value: grant }],
        update: { revoked: true },
      }),
    );
    for (const model of ["oauthAccessToken", "oauthRefreshToken"])
      yield* authCall(() =>
        ctx.context.adapter.deleteMany({ model, where: [{ field: "referenceId", value: grant }] }),
      );
  });

// external: better-auth stores refresh tokens and authorization codes as unpadded base64url SHA-256 by default, and grantOAuthPlugins keeps that default.
const storedToken = (token: string) =>
  Effect.map(
    Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))),
    (digest) => Base64Url.encode(new Uint8Array(digest)),
  );

const refreshed = (ctx: GenericEndpointContext, token: string) =>
  Effect.gen(function* () {
    const stored = yield* storedToken(token);
    const row = Schema.decodeUnknownOption(TokenRow)(
      yield* authCall(() =>
        ctx.context.adapter.findOne({
          model: "oauthRefreshToken",
          where: [{ field: "token", value: stored }],
        }),
      ),
    );
    return Option.isNone(row)
      ? undefined
      : { grant: row.value.referenceId, resources: resourcesOf(row.value.resources) };
  });

const coded = (ctx: GenericEndpointContext, code: string) =>
  Effect.gen(function* () {
    const stored = yield* storedToken(code);
    const row = Schema.decodeUnknownOption(VerificationRow)(
      yield* authCall(() =>
        ctx.context.adapter.findOne({
          model: "verification",
          where: [{ field: "identifier", value: stored }],
        }),
      ),
    );
    const value = Option.flatMap(row, (found) =>
      Schema.decodeUnknownOption(CodeValue)(found.value),
    );
    if (Option.isNone(value) || value.value.referenceId === undefined) return undefined;
    const resources = resourcesOf(value.value.resource);
    return {
      grant: value.value.referenceId,
      resources: resources.length > 0 ? resources : resourcesOf(value.value.query.resource),
    };
  });

export const appGrantPlugin = (options: AppGrantOptions) =>
  ({
    id: "executor-app-grants",
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === "/oauth2/token",
          handler: createAuthMiddleware((ctx) =>
            runAuth(
              Effect.gen(function* () {
                const request = Schema.decodeUnknownOption(TokenRequest)(ctx.body);
                if (Option.isNone(request)) return;
                const issued =
                  request.value.grant_type === "refresh_token"
                    ? yield* refreshed(ctx, request.value.refresh_token)
                    : yield* coded(ctx, request.value.code);
                if (issued === undefined) return;
                const app = grantTarget(options.resourceOrigins, issued.resources);
                const forApp = app?.kind === "mcp" && app.app !== undefined;
                const bound = yield* calling(() => options.appGrant(issued.grant));
                if (bound === undefined ? !forApp : bound.live) return;
                yield* revoke(ctx, issued.grant);
                return yield* Effect.fail(
                  new APIError("BAD_REQUEST", {
                    error: "invalid_grant",
                    error_description:
                      "The app this grant was given for is gone or has another address now. Authorize again.",
                  }),
                );
              }),
            ),
          ),
        },
      ],
      after: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === "/oauth2/consent",
          handler: createAuthMiddleware((ctx) =>
            runAuth(
              Effect.gen(function* () {
                const consent = Schema.decodeUnknownOption(ConsentRequest)(ctx.body);
                if (Option.isNone(consent)) return;
                const query = new URLSearchParams(consent.value.oauth_query);
                const target = grantTarget(options.resourceOrigins, query.getAll("resource"));
                if (target?.kind !== "mcp" || target.app === undefined) return;
                const app = target.app;
                if (isAPIError(ctx.context.returned) && ctx.context.returned.statusCode >= 400)
                  return;
                const selected = yield* authCall(() => consentGrant.get());
                if (selected === null) return yield* Effect.fail(unavailable());
                const grant = selected.id;
                const consented = yield* authCall(() =>
                  ctx.context.adapter.findOne({
                    model: "oauthConsent",
                    where: [{ field: "referenceId", value: grant }],
                  }),
                );
                if (consented === null) return yield* Effect.fail(unavailable());
                const row = Schema.decodeUnknownOption(GrantRow)(
                  yield* authCall(() =>
                    ctx.context.adapter.findOne({
                      model: "mcpGrant",
                      where: [{ field: "id", value: grant }],
                    }),
                  ),
                );
                if (Option.isNone(row)) return yield* Effect.fail(unavailable());
                const organization = row.value.resource;
                if (yield* calling(() => options.bindAppGrant({ grant, app, organization })))
                  return;
                yield* revoke(ctx, grant);
                return yield* Effect.fail(
                  new APIError("FORBIDDEN", {
                    message: "This app is no longer available in this organization.",
                  }),
                );
              }),
            ),
          ),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
