import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { SignClient } from "./client";
import { canonicalData } from "./data";
import {
  SignerCeremony,
  initialCeremonyState,
  type DataRenderContext,
  type SignerCeremonyProps,
  type SignerCeremonyState,
} from "./SignerCeremony";
import type { Field, SignActivityEvent, SignerView } from "./types";

/*
 * Data mode, fields ON the document: the control `ctx.renderField(id)` returns
 * is completed where the host placed it. A signature or initials field with no
 * mark adopted opens the signature pad from that spot, the signer adopts a mark
 * there, and the field shows it in place. Nothing here completes a field
 * without the signer pressing a button.
 */

afterEach(() => cleanup());
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

const DATA = { quote: "Q-7", total: 1250 };
const CANONICAL = canonicalData(DATA);
let SHA = "";
beforeEach(async () => {
  const { dataSha256 } = await import("./data");
  SHA = await dataSha256(DATA);
});

function field(id: string, kind: Field["kind"], label: string | null = null): Field {
  return { id, signer_id: "alice", kind, anchor: null, required: true, label, placement: null, completed: false };
}

function view(): SignerView {
  return {
    envelope: { id: "01JDATA", title: "Quote Q-7", status: "sent", mode: "data", data_sha256: SHA, sent_at: "2026-11-28T12:00:00Z" },
    signer: { id: "alice", name: "Alice", email: "alice@example.com", status: "viewed", consent_at: "2026-11-28T12:01:00Z", signed_at: null, declined_at: null },
    consent: { required: true, text: "I agree.", version: "1" },
    adoption_text: "I adopt this mark as my signature.",
    fields: [field("sig", "signature", "Client signature"), field("ini", "initials"), field("date", "date_signed")],
  };
}

function client(): SignClient {
  return {
    signerData: vi.fn(async () => ({ text: CANONICAL, sha256: SHA })),
    reportRendered: vi.fn(async () => undefined),
    reportPageView: vi.fn(async () => undefined),
  } as unknown as SignClient;
}

/** The host's document: each field's control sits in the document, at its place. */
function Doc({ ctx }: { ctx: DataRenderContext }) {
  useEffect(() => ctx.reportLayout({ pages: 1 }), [ctx]);
  return (
    <article data-host-doc="">
      {ctx.fields.map((f) => (
        <div key={f.id} data-host-place={f.id}>
          {ctx.renderField(f.id)}
        </div>
      ))}
    </article>
  );
}

function Harness({ initial, onState, ...props }: { initial: SignerCeremonyState; onState?: (s: SignerCeremonyState) => void } & Partial<SignerCeremonyProps>) {
  const [state, setState] = useState(initial);
  // One client per ceremony, as a host holds it: a new one would re-open the document.
  const [signClient] = useState(client);
  return (
    <SignerCeremony
      token="tok"
      client={signClient}
      renderData={(_data, ctx) => <Doc ctx={ctx} />}
      renderer="test quote @ 1"
      {...props}
      value={state}
      onChange={(next) => {
        onState?.(next);
        setState(next);
      }}
    />
  );
}

const placed = (id: string) => document.querySelector<HTMLElement>(`[data-host-place="${id}"] [data-fancy-sign-field-slot="${id}"]`);
const placedAction = (id: string) => placed(id)!.querySelector<HTMLButtonElement>('[data-fancy-sign-action="complete-field"]');
const dialog = () => document.querySelector<HTMLElement>('[data-fancy-sign-panel="adopt"]');

async function opened(patch: Partial<SignerCeremonyState> = {}, onState?: (s: SignerCeremonyState) => void, onActivity?: (e: SignActivityEvent) => void) {
  render(<Harness initial={{ ...initialCeremonyState(), step: "review", view: view(), ...patch }} onState={onState} onActivity={onActivity} />);
  await waitFor(() => {
    if (!placed("sig")) throw new Error("not placed yet");
  });
}

describe("data mode: completing a field where it sits on the document", () => {
  it("places a compact control per field, marked as placed, inside the host's document", async () => {
    await opened();
    for (const id of ["sig", "ini", "date"]) {
      const slot = placed(id)!;
      const control = slot.querySelector<HTMLElement>("[data-fancy-sign-placed]")!;
      expect(control).toBeTruthy();
      expect(control.getAttribute("data-fancy-sign-field")).toBe(id);
      expect(control.getAttribute("data-fancy-sign-field-completed")).toBe("false");
      expect(control.className).toContain("fancy-sign-placed");
    }
    // A signature field on the page is NOT blocked by a missing mark: it is where the mark is adopted.
    expect(placedAction("sig")!.disabled).toBe(false);
    expect(placed("sig")!.querySelector("[data-fancy-sign-field-blocked]")).toBeNull();
    expect(placedAction("sig")!.textContent).toBe("Sign here");
    expect(placedAction("ini")!.textContent).toBe("Initial here");
    expect(placedAction("date")!.textContent).toBe("Date it");
  });

  it("opens the signature pad from the field, and adopting there completes that field in place", async () => {
    let last: SignerCeremonyState | null = null;
    const events: SignActivityEvent[] = [];
    await opened({}, (s) => (last = s), (e) => events.push(e));

    act(() => placedAction("sig")!.click());
    const panel = dialog()!;
    expect(panel).toBeTruthy();
    expect(panel.getAttribute("data-fancy-sign-adopt-field")).toBe("sig");
    expect(last!.adoptingField).toBe("sig");
    // The dialog is named for the field (Modal.Header, its accessible name).
    expect(panel.closest('[role="dialog"]')!.textContent).toContain("Client signature");
    expect(panel.querySelector("[data-fancy-sign-adoption-text]")!.textContent).toBe("I adopt this mark as my signature.");
    const adopt = panel.querySelector<HTMLButtonElement>('[data-fancy-sign-action="adopt-and-complete"]')!;
    // Nothing to adopt yet.
    expect(adopt.disabled).toBe(true);
    expect(last!.completedFields).toEqual([]);

    act(() => panel.querySelector<HTMLButtonElement>('[data-fancy-sign-action="mark-mode-typed"]')!.click());
    fireEvent.change(panel.querySelector<HTMLInputElement>("[data-fancy-sign-pad-typed]")!, { target: { value: "Alice Example" } });
    expect(adopt.disabled).toBe(false);
    act(() => adopt.click());

    expect(dialog()).toBeNull();
    expect(last!.adoptingField).toBeNull();
    expect(last!.mark).toEqual({ kind: "typed", text: "Alice Example" });
    expect(last!.completedFields).toEqual(["sig"]);
    const control = placed("sig")!.querySelector<HTMLElement>("[data-fancy-sign-placed]")!;
    expect(control.getAttribute("data-fancy-sign-field-completed")).toBe("true");
    expect(control.querySelector('[data-fancy-sign-mark-preview="typed"]')!.textContent).toBe("Alice Example");
    // The checklist is the same state.
    expect(document.querySelector('[data-fancy-sign-checklist="sig"] [data-fancy-sign-field-completed]')!.getAttribute("data-fancy-sign-field-completed")).toBe("true");
    expect(events.map((e) => e.action)).toEqual(expect.arrayContaining(["adopt-open", "field-completed"]));
    // Activity never carries mark points or text.
    expect(JSON.stringify(events)).not.toContain("Alice Example");
  });

  it("completes in one press once a mark is adopted, with no dialog", async () => {
    let last: SignerCeremonyState | null = null;
    await opened({ mark: { kind: "typed", text: "A.E." } }, (s) => (last = s));
    act(() => placedAction("ini")!.click());
    expect(dialog()).toBeNull();
    expect(last!.completedFields).toEqual(["ini"]);
    expect(placed("ini")!.querySelector('[data-fancy-sign-mark-preview="typed"]')!.textContent).toBe("A.E.");
  });

  it("dates a date field in one press, with no mark needed", async () => {
    let last: SignerCeremonyState | null = null;
    await opened({}, (s) => (last = s));
    act(() => placedAction("date")!.click());
    expect(dialog()).toBeNull();
    expect(last!.completedFields).toEqual(["date"]);
    expect(placed("date")!.querySelector("[data-fancy-sign-field-value]")!.textContent).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("cancelling the dialog completes nothing", async () => {
    let last: SignerCeremonyState | null = null;
    await opened({}, (s) => (last = s));
    act(() => placedAction("sig")!.click());
    act(() => dialog()!.querySelector<HTMLButtonElement>('[data-fancy-sign-action="cancel-adopt"]')!.click());
    expect(dialog()).toBeNull();
    expect(last!.adoptingField).toBeNull();
    expect(last!.completedFields).toEqual([]);
  });

  it("restores an open dialog from controlled state, and drops one for an unknown field", async () => {
    await opened({ adoptingField: "ini" });
    expect(dialog()!.getAttribute("data-fancy-sign-adopt-field")).toBe("ini");
    cleanup();
    await opened({ adoptingField: "nope" });
    expect(dialog()).toBeNull();
  });

  it("offers the same action from the checklist: the signature entry opens the pad, never 'Adopt a signature first'", async () => {
    let last: SignerCeremonyState | null = null;
    await opened({}, (s) => (last = s));
    const entry = document.querySelector<HTMLElement>('[data-fancy-sign-checklist="sig"]')!;
    expect(entry.textContent).not.toContain("Adopt a signature first");
    expect(entry.querySelector("[data-fancy-sign-field-blocked]")).toBeNull();
    const action = entry.querySelector<HTMLButtonElement>('[data-fancy-sign-action="complete-field"]')!;
    expect(action.disabled).toBe(false);

    act(() => action.click());
    expect(dialog()!.getAttribute("data-fancy-sign-adopt-field")).toBe("sig");
    expect(last!.completedFields).toEqual([]);

    const panel = dialog()!;
    act(() => panel.querySelector<HTMLButtonElement>('[data-fancy-sign-action="mark-mode-typed"]')!.click());
    fireEvent.change(panel.querySelector<HTMLInputElement>("[data-fancy-sign-pad-typed]")!, { target: { value: "Alice" } });
    act(() => panel.querySelector<HTMLButtonElement>('[data-fancy-sign-action="adopt-and-complete"]')!.click());
    expect(last!.completedFields).toEqual(["sig"]);
    // The same field on the page shows it too: one state.
    expect(placed("sig")!.querySelector("[data-fancy-sign-placed]")!.getAttribute("data-fancy-sign-field-completed")).toBe("true");
  });

  it("starts with no dialog open", () => {
    expect(initialCeremonyState().adoptingField).toBeNull();
  });
});
