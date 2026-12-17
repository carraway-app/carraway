import { expect, it, vi } from "vitest";
import { positionierePopup } from "./scrollen";

it("hält auch ausgelagerte Menüs innerhalb der sichtbaren Inhaltsspalte", () => {
  const bereich = document.createElement("div");
  bereich.dataset.popupBereich = "";
  const knopf = bereich.appendChild(document.createElement("button"));
  const popup = document.createElement("div");
  Object.defineProperty(popup, "offsetWidth", { value: 360 });
  const spalte = vi.spyOn(bereich, "getBoundingClientRect").mockReturnValue(new DOMRect(296, 0, 504, 700));
  const anker = vi.spyOn(knopf, "getBoundingClientRect").mockReturnValue(new DOMRect(328, 100, 190, 32));
  positionierePopup(knopf, popup, { kante: "rechts" });
  expect(popup.style.left).toBe("304px");
  expect(popup.style.getPropertyValue("--cw-popup-breite")).toBe("488px");
  anker.mockReturnValue(new DOMRect(640, 100, 128, 32));
  positionierePopup(knopf, popup);
  expect(popup.style.left).toBe("432px");
  spalte.mockReturnValue(new DOMRect(0, 0, 800, 700));
  anker.mockReturnValue(new DOMRect(24, 100, 190, 32));
  positionierePopup(knopf, popup, { kante: "rechts" });
  expect(popup.style.left).toBe("8px");
});
