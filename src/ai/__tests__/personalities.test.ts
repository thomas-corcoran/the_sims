import { describe, it, expect } from "vitest";
import { getPersonalityPrompt } from "../personalities";

const KNOWN_TRAITS = ["foodie", "neat", "loner", "socialite", "active", "nightowl"];

describe("getPersonalityPrompt", () => {
  it("returns different prompts for different traits", () => {
    const prompts = KNOWN_TRAITS.map((t) => getPersonalityPrompt(t, "Test"));
    const unique = new Set(prompts);
    expect(unique.size).toBe(KNOWN_TRAITS.length);
  });

  it("all trait ids produce non-empty prompts", () => {
    for (const trait of KNOWN_TRAITS) {
      const prompt = getPersonalityPrompt(trait, "Sim");
      expect(prompt.length).toBeGreaterThan(0);
      expect(prompt).toContain("Sim");
    }
  });

  it("unknown trait falls back to default", () => {
    const prompt = getPersonalityPrompt("nonexistent", "Bob");
    expect(prompt).toContain("Bob");
    expect(prompt.length).toBeGreaterThan(0);
    // Should differ from known traits
    const knownPrompt = getPersonalityPrompt("foodie", "Bob");
    expect(prompt).not.toBe(knownPrompt);
  });
});
