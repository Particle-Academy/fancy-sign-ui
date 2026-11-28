import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { CompletionCertificate } from "./CompletionCertificate";
import type { Completion, DataCompletion } from "./types";

/*
 * The certificate shows either completion: the v1 PDF record, or the v2
 * data-mode record (fancy-sign 0.7), whose hashes are of the signed DATA and
 * which binds one sealed signature record per signer. Each row says which
 * record it shows, so a v2 record is never shown under PDF labels.
 */

afterEach(() => cleanup());

const H = (c: string) => c.repeat(64);

const v2: DataCompletion = {
  type: "fancy-sign.completion",
  version: 2,
  mode: "data",
  envelope_id: "env_1",
  data_sha256: H("a"),
  data_bytes: 1234,
  canonical: "fsig-data-1",
  profile: "last-word",
  fields_sha256: H("b"),
  signers: [
    { id: "s1", name: "Jordan Lee", email: "jordan@example.com", signed_at: "2026-11-28T12:05:00Z", method: "otp", otp_seq: 9, consent_seq: 5, signature: "fsig_sig_v1_" + H("c") },
  ],
  chain_head: H("d"),
  nonce: "0".repeat(32),
  key_id: "none (demo)",
  token: "fsig_v2_" + H("e"),
  seal: "none",
};

const v1: Completion = {
  type: "fancy-sign.completion",
  version: 1,
  envelope_id: "env_2",
  as_sent_sha256: H("1"),
  final_sha256: H("2"),
  signers: [{ id: "s1", name: "Pat", email: "pat@example.com", signed_at: "2026-11-28T12:05:00Z", method: "otp", otp_seq: 3, consent_seq: 2 }],
  chain_head: H("3"),
  nonce: "1".repeat(32),
  key_id: "k1",
  token: "fsig_v1_" + H("4"),
  seal: "c2VhbA==",
};

const value = (key: string) => document.querySelector(`[data-fancy-sign-cert-value="${key}"]`)?.textContent ?? null;

describe("CompletionCertificate: the data-mode (v2) record", () => {
  it("shows the signed data's hash, size, canonical form and profile, and no PDF hashes", () => {
    render(<CompletionCertificate completion={v2} title="Quote Q-1" />);
    const root = document.querySelector<HTMLElement>('[data-fancy-sign-surface="completion-certificate"]')!;
    expect(root.getAttribute("data-fancy-sign-cert-mode")).toBe("data");
    expect(value("data_sha256")).toBe(H("a"));
    expect(value("data_bytes")).toBe("1234");
    expect(value("canonical")).toBe("fsig-data-1");
    expect(value("profile")).toBe("last-word");
    expect(value("fields_sha256")).toBe(H("b"));
    expect(value("token")).toBe("fsig_v2_" + H("e"));
    expect(value("as_sent_sha256")).toBeNull();
    expect(value("final_sha256")).toBeNull();
    expect(root.textContent).toContain("Signed data SHA-256");
    expect(root.textContent).not.toContain("As-sent SHA-256");
  });

  it("names each signer's sealed signature record", () => {
    render(<CompletionCertificate completion={v2} />);
    expect(document.querySelector('[data-fancy-sign-cert-signature="s1"]')!.textContent).toBe("fsig_sig_v1_" + H("c"));
    expect(document.querySelector('[data-fancy-sign-cert-signer="s1"]')!.textContent).toContain("Jordan Lee");
  });

  it("shows a record with no profile as none, not as the word null", () => {
    render(<CompletionCertificate completion={{ ...v2, profile: null }} />);
    expect(value("profile")).toBe("none");
  });

  it("keeps the v1 PDF record exactly as before", () => {
    render(<CompletionCertificate completion={v1} />);
    const root = document.querySelector<HTMLElement>('[data-fancy-sign-surface="completion-certificate"]')!;
    expect(root.getAttribute("data-fancy-sign-cert-mode")).toBe("pdf");
    expect(value("as_sent_sha256")).toBe(H("1"));
    expect(value("final_sha256")).toBe(H("2"));
    expect(value("data_sha256")).toBeNull();
    expect(document.querySelector("[data-fancy-sign-cert-signature]")).toBeNull();
  });
});
