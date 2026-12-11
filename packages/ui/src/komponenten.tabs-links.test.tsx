import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Tabs } from "./index";

describe("Tabs mit eigener Adresse", () => {
  it("rendert Reiter mit href als Link; einfacher Klick wechselt ohne Navigation, Strg-Klick bleibt dem Browser", () => {
    const wechsel = vi.fn();
    render(<Tabs aria-label="Bereiche" aktiv="a" onWechsel={wechsel} tabs={[{ id: "a", label: "Eins", href: "/eins" }, { id: "b", label: "Zwei", href: "/zwei" }]} />);
    const zwei = screen.getByRole("tab", { name: "Zwei" });
    expect(zwei.tagName).toBe("A");
    expect(zwei.getAttribute("href")).toBe("/zwei");
    // Einfacher Klick: Standardaktion verhindert, Wechsel über onWechsel.
    expect(fireEvent.click(zwei)).toBe(false);
    expect(wechsel).toHaveBeenCalledWith("b");
    wechsel.mockClear();
    expect(fireEvent.click(zwei, { ctrlKey: true })).toBe(true);
    expect(wechsel).not.toHaveBeenCalled();
  });

  it("Reiter ohne href bleiben Schaltflächen", () => {
    render(<Tabs aria-label="Bereiche" aktiv="a" onWechsel={() => {}} tabs={[{ id: "a", label: "Eins" }, { id: "b", label: "Zwei" }]} />);
    expect(screen.getByRole("tab", { name: "Zwei" }).tagName).toBe("BUTTON");
  });
});
