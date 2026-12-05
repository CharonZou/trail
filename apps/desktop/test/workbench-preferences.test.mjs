import assert from "node:assert/strict";
import test from "node:test";
import {
  loadWorkbenchRef,
  saveWorkbenchRef,
  WORKBENCH_PREFERENCE_KEY,
} from "../src/lib/workbench-preferences.ts";

function mockStorage() {
  const values = new Map();
  return {
    values,
    storage: {
      getItem(key) {
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        values.set(key, String(value));
      },
      removeItem(key) {
        values.delete(key);
      },
      clear() {
        values.clear();
      },
      key() {
        return null;
      },
      get length() {
        return values.size;
      },
    },
  };
}

test("save then load returns the persisted workbench ref", () => {
  const { storage } = mockStorage();
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = storage;
  try {
    saveWorkbenchRef("acme.orchestration/main");
    assert.equal(loadWorkbenchRef(), "acme.orchestration/main");
    saveWorkbenchRef("normal");
    assert.equal(loadWorkbenchRef(), "normal");
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("a missing or corrupted value falls back to the default workbench", () => {
  const { storage, values } = mockStorage();
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = storage;
  try {
    assert.equal(loadWorkbenchRef(), "normal");
    values.set(WORKBENCH_PREFERENCE_KEY, "{broken json");
    assert.equal(loadWorkbenchRef(), "normal");
    values.set(WORKBENCH_PREFERENCE_KEY, JSON.stringify(42));
    assert.equal(loadWorkbenchRef(), "normal");
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("the preference layer stores any raw ref; known-entry validation lives in the store", () => {
  const { storage } = mockStorage();
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = storage;
  try {
    saveWorkbenchRef("unknown/stale-ref");
    assert.equal(loadWorkbenchRef(), "unknown/stale-ref");
  } finally {
    globalThis.localStorage = previousStorage;
  }
});
