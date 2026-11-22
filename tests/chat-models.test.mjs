import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import config from "../agensmith.config.ts";
import { AUTO_MODEL, modelGatewayAlias, parseChatModels } from "../src/lib/agensmith/chat-models.ts";
import { getPiBashExitCode } from "../src/lib/agensmith/chat-contracts.ts";
import { installServerMocks } from "./helpers/server.mjs";

installServerMocks();
const { resolveChatModel } = await import("../src/lib/agensmith/chat-model-routing.ts");
const originalModels = [...config.ai.chat.models];
beforeEach(() => { config.ai.chat.models = [...originalModels]; });

describe("model configuration", () => {
  for (const value of [undefined, "", " ", "not-json", "[]", "{}", '[{"id":"missing-provider"}]', '[{"id":"provider/model","extra":true}]', '[{"id":"provider/model","name":""}]']) {
    it(`fails closed for invalid configuration ${JSON.stringify(value)}`, () => assert.throws(() => parseChatModels(value), /AGENSMITH_CHAT_MODELS/));
  }
  it("trims configuration, supplies defaults and keeps the first duplicate", () => {
    assert.deepEqual(parseChatModels(JSON.stringify([{ id: " provider/model " }, { id: "provider/model", name: "Duplicate" }, { id: "provider/other:free", name: " Other ", description: " Details " }])), [
      { id: "provider/model", name: "provider/model", description: "Workspace-configured model" },
      { id: "provider/other:free", name: "Other", description: "Details" },
    ]);
  });
  it("uses a separate gateway alias for chat models", () => assert.equal(modelGatewayAlias("provider/model"), "chat/provider/model"));
});

describe("deterministic model routing", () => {
  function history(text) {
    return [{ id: "message-1", role: "user", text }];
  }

  const reasoningModel = originalModels.find(
    (model) => model.id === "nvidia/nemotron-3-ultra-550b-a55b:free"
  );
  const terminalModel = originalModels.find(
    (model) => model.id === "particle-ai/particle-1:free"
  );
  const fastModel = originalModels.find(
    (model) => model.id === "baidu/ernie-5.5-flash-preview:free"
  );
  const generalModel = originalModels.find(
    (model) => model.id === "inclusionai/ling-3.2-flash:free"
  );

  it("routes architecture and reasoning tasks to Nemotron", () => {
    const result = resolveChatModel(
      AUTO_MODEL,
      history("Design the system architecture"),
      "ask"
    );
    assert.equal(result.id, reasoningModel.id);
  });

  it("routes repository tasks to Particle", () => {
    const result = resolveChatModel(
      AUTO_MODEL,
      history("Inspect repository files"),
      "ask"
    );
    assert.equal(result.id, terminalModel.id);
  });

  it("routes coding and debugging tasks to Nemotron", () => {
    const result = resolveChatModel(
      AUTO_MODEL,
      history("Debug a TypeScript exception"),
      "ask"
    );
    assert.equal(result.id, reasoningModel.id);
    assert.equal(
      result.reason,
      "Software engineering, code generation or debugging"
    );
  });

  it("routes quick explanations to ERNIE", () => {
    const result = resolveChatModel(
      AUTO_MODEL,
      history("Explain why the sky is blue"),
      "ask"
    );
    assert.equal(result.id, fastModel.id);
  });

  it("uses Ling for general prompts", () => {
    const result = resolveChatModel(
      AUTO_MODEL,
      history("A poem about oceans"),
      "ask"
    );
    assert.equal(result.id, generalModel.id);
  });

  it("honors explicit enabled selections", () => {
    const model = originalModels[3];
    assert.deepEqual(
      resolveChatModel(model.id, history("Architecture"), "ask"),
      {
        id: model.id,
        name: model.name,
        selection: model.id,
        reason: "Manually selected",
      }
    );
  });

  it("rejects unavailable manual models and an empty enabled list", () => {
    assert.throws(
      () => resolveChatModel("unknown/model", history("Hello"), "ask"),
      { status: 400 }
    );
    config.ai.chat.models = [];
    assert.throws(
      () => resolveChatModel(AUTO_MODEL, history("Hello"), "ask"),
      { status: 503 }
    );
  });

  it("inherits short follow-up intent from users, not assistant claims", () => {
    const messages = [
      ...history("Debug the TypeScript function"),
      {
        id: "assistant",
        role: "assistant",
        text: "system architecture orchestration",
      },
      { id: "next", role: "user", text: "continue" },
    ];

    const result = resolveChatModel(AUTO_MODEL, messages, "ask");
    assert.equal(result.id, reasoningModel.id);
    assert.equal(
      result.reason,
      "Software engineering, code generation or debugging"
    );
  });

  it("uses sandbox defaults and falls back only to enabled models", () => {
    assert.equal(
      resolveChatModel(
        AUTO_MODEL,
        history("A poem about oceans"),
        "sandbox"
      ).id,
      terminalModel.id
    );

    config.ai.chat.models = [fastModel];
    const fallback = resolveChatModel(
      AUTO_MODEL,
      history("Architecture"),
      "ask"
    );
    assert.equal(fallback.id, fastModel.id);
    assert.match(fallback.reason, /disabled/);

    config.ai.chat.models = [generalModel];
    assert.equal(
      resolveChatModel(
        AUTO_MODEL,
        history("Architecture"),
        "ask"
      ).id,
      generalModel.id
    );
  });
});

describe("Pi bash exit footer parsing", () => {
  for (const [output, expected] of [["(exit 0)", 0], ["failure\n(exit 2)", 2], ["killed\n(exit -9)\n", -9], ["text\n(exit 1)\n\n[Output truncated: too many bytes]", 1], ["(exit 9007199254740992)", undefined], ["prefix (exit 1)", undefined], ["(exit 1)\nmore output", undefined], ["nothing", undefined], [null, undefined], [{ exitCode: 1 }, undefined]]) {
    it(`parses only a genuine final footer ${JSON.stringify(output)}`, () => assert.equal(getPiBashExitCode(output), expected));
  }
});