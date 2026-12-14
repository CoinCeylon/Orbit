import assert from "node:assert/strict";
import { test } from "node:test";
import { listCardanoWallets, listMidnightWallets, walletErrorMessage } from "../lib/browser-wallets";

const cip30 = (name: string) => ({ name, icon: "data:,", apiVersion: "1.0.0", enable: async () => ({}) });

test("lists every CIP-30 wallet, Eternl first, without duplicates or non-wallets", () => {
  const found = listCardanoWallets({
    lace: cip30("lace"), nami: cip30("Nami"), eternl: cip30("eternl"), ccvault: cip30("eternl"),
    isEnabled: () => true, broken: { name: "no enable" }, empty: null,
  });
  assert.deepEqual(found.map(o => o.key), ["eternl", "lace", "nami"]);
  assert.deepEqual(listCardanoWallets(undefined), []);
});

test("works without Lace or any Midnight wallet", () => {
  assert.deepEqual(listCardanoWallets({ typhoncip30: cip30("Typhon") }).map(o => o.name), ["Typhon"]);
  assert.deepEqual(listMidnightWallets(undefined), []);
});

test("accepts any Midnight wallet with DApp Connector API v4", () => {
  const connect = async () => ({});
  const found = listMidnightWallets({
    a: { name: "Lace", rdns: "io.lace.wallet", apiVersion: "4.0.1", connect },
    b: { rdns: "xyz.1am.wallet", apiVersion: "4.1.0", connect },
    old: { name: "Old", apiVersion: "3.0.0", connect },
    none: { name: "No connect", apiVersion: "4.0.0" },
  });
  assert.deepEqual(found.map(o => o.name), ["Lace", "xyz.1am.wallet"]);
});

test("reads CIP-30 error objects as well as Error", () => {
  assert.equal(walletErrorMessage({ code: -3, info: "User declined" }, "x"), "User declined");
  assert.equal(walletErrorMessage(new Error("boom"), "x"), "boom");
  assert.equal(walletErrorMessage(undefined, "fallback"), "fallback");
});
