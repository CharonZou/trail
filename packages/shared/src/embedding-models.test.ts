import { describe, expect, it } from "vitest";
import {
  LOCAL_EMBEDDING_PRESETS,
  poolingForEmbeddingModel,
  queryPrefixFor,
} from "./types/embedding-models.js";

describe("local embedding presets", () => {
  it("names one repository per preset and no duplicate ids", () => {
    const ids = LOCAL_EMBEDDING_PRESETS.map((preset) => preset.repoId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of LOCAL_EMBEDDING_PRESETS) {
      expect(preset.repoId).toMatch(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/);
    }
  });

  it("declares a positive width for every preset", () => {
    for (const preset of LOCAL_EMBEDDING_PRESETS) {
      expect(preset.dimension).toBeGreaterThan(0);
      expect(preset.label.trim()).not.toBe("");
      expect(preset.sizeLabel.trim()).not.toBe("");
    }
  });

  it("recommends exactly one checkpoint", () => {
    const recommended = LOCAL_EMBEDDING_PRESETS.filter(
      (preset) => preset.recommended,
    );
    expect(recommended).toHaveLength(1);
  });
});

describe("embedding pooling", () => {
  it("uses CLS pooling for BGE and text2vec checkpoints", () => {
    expect(poolingForEmbeddingModel("Xenova/bge-small-zh-v1.5")).toBe("cls");
    expect(poolingForEmbeddingModel("Xenova/bge-base-en-v1.5")).toBe("cls");
    expect(poolingForEmbeddingModel(null, "D:\\models\\text2vec-base")).toBe(
      "cls",
    );
  });

  it("uses mean pooling for MiniLM, E5 and paraphrase checkpoints", () => {
    expect(poolingForEmbeddingModel("Xenova/all-MiniLM-L6-v2")).toBe("mean");
    expect(poolingForEmbeddingModel("Xenova/multilingual-e5-small")).toBe("mean");
    expect(
      poolingForEmbeddingModel(
        "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
      ),
    ).toBe("mean");
  });

  it("reads a local directory name as well as a repository id", () => {
    expect(poolingForEmbeddingModel(null, "D:\\models\\BGE-Small-ZH")).toBe(
      "cls",
    );
    expect(poolingForEmbeddingModel(null, null)).toBe("mean");
  });
});

describe("query prefixes", () => {
  it("adds the retrieval instruction for Chinese BGE", () => {
    expect(queryPrefixFor("Xenova/bge-small-zh-v1.5")).toBe(
      "为这个句子生成表示以用于检索相关文章：",
    );
  });

  it("adds the passage-search instruction for English BGE", () => {
    expect(queryPrefixFor("Xenova/bge-small-en-v1.5")).toBe(
      "Represent this sentence for searching relevant passages: ",
    );
  });

  it("adds the E5 query prefix, and nothing for symmetric checkpoints", () => {
    expect(queryPrefixFor("Xenova/multilingual-e5-small")).toBe("query: ");
    expect(queryPrefixFor("Xenova/all-MiniLM-L6-v2")).toBe("");
    expect(queryPrefixFor(null)).toBe("");
  });
});
