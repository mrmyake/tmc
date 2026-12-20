/**
 * Proefles altijd gratis (besluit 2026-12-20): de twee oude ingangen sturen
 * tijdelijk (307) door naar /proefles, op een exact pad, zodat
 * /proefles/boeken/bedankt (terugkeer na Mollie) en /proefles/annuleren/...
 * op hun eigen URL blijven. Next geeft de querystring vanzelf door als de
 * destination er geen heeft; dat toetsen we door te eisen dat de destination
 * kaal is.
 * Run: node --import tsx --test scripts/opening-trial/redirects.test.mts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as ConfigModule from "../../next.config";

type Redirect = { source: string; destination: string; permanent?: boolean; statusCode?: number; has?: unknown };
const mod = ConfigModule as unknown as { default?: { default?: unknown } };
const config = ((mod.default as { redirects?: unknown })?.redirects ? mod.default : mod.default?.default) as {
  redirects: () => Promise<Redirect[]>;
};

test("oude proefles-ingangen: 307 naar /proefles, exact pad, querystring blijft", async () => {
  const redirects = await config.redirects();
  for (const source of ["/proefles/gratis", "/proefles/boeken"]) {
    const rules = redirects.filter((r) => r.source === source);
    assert.equal(rules.length, 1, `${source}: precies een regel`);
    const rule = rules[0];
    assert.equal(rule.destination, "/proefles", source);
    assert.equal(rule.permanent, false, `${source}: tijdelijk (307), omkeerbaar`);
    assert.equal(rule.statusCode, undefined, source);
    assert.equal(rule.has, undefined, `${source}: geldt voor elke host`);
    assert.ok(!rule.destination.includes("?"), `${source}: kale destination, query gaat vanzelf mee`);
  }
});

test("geen regel vangt de bedankpagina, de annuleerlink of de codeflow", async () => {
  const redirects = await config.redirects();
  const keep = ["/proefles/boeken/bedankt", "/proefles/annuleren/abc", "/proefles/code", "/proefles/code/start", "/losse-les"];
  for (const r of redirects) {
    for (const path of keep) {
      assert.notEqual(r.source, path, `${path} mag geen redirect-source zijn`);
    }
    // Geen wildcard onder /proefles of /losse-les.
    assert.ok(!/^\/proefles\/.*[:*(]/.test(r.source), `wildcard onder /proefles: ${r.source}`);
    assert.ok(!r.source.startsWith("/losse-les"), r.source);
  }
});
