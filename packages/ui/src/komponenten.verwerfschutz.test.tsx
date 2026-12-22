import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, Dialog, Feld, Seitenpanel, Segment, type Verwerfschutz } from "./index";

afterEach(cleanup);

const rueckfrage = () => screen.queryByRole("alertdialog", { name: "Eingaben verwerfen?" });
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
const klick = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const tippe = (label: string) => {
  const feld = screen.getByLabelText(label) as HTMLInputElement;
  feld.focus();
  fireEvent.change(feld, { target: { value: "Beispiel" } });
  return feld;
};

function Formular({ schliessen, ...schutz }: { schliessen: () => void } & Verwerfschutz) {
  const [offen, setOffen] = useState(true);
  const zu = () => {
    schliessen();
    setOffen(false);
  };
  return offen ? (
    <Dialog titel="Neu" onSchliessen={zu} {...schutz}>
      <form>
        <Feld label="Name" />
        <Segment aria-label="Art" options={[{ wert: "a", label: "A" }, { wert: "b", label: "B" }]} value="a" onChange={() => {}} />
      </form>
      <Button onClick={zu}>Speichern</Button>
    </Dialog>
  ) : null;
}

describe("Dialog mit Eingaben", () => {
  it("unverändert schließt er sofort, mit „Abbrechen“ im Fuß", () => {
    const schliessen = vi.fn();
    render(<Formular schliessen={schliessen} />);
    klick("Abbrechen");
    expect(schliessen).toHaveBeenCalledOnce();
  });

  it.each([
    ["Escape", escape],
    ["Hintergrund", () => fireEvent.mouseDown(document.querySelector(".cw-dialoghintergrund")!)],
    ["Abbrechen", () => klick("Abbrechen")],
  ])("fragt bei %s nach und behält auf Wunsch die Eingaben", (_, versuche) => {
    const schliessen = vi.fn();
    render(<Formular schliessen={schliessen} />);
    tippe("Name");
    versuche();
    expect(rueckfrage()).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Weiter bearbeiten" }));
    klick("Weiter bearbeiten");
    expect(rueckfrage()).toBeNull();
    expect(schliessen).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Beispiel");
    versuche();
    klick("Verwerfen");
    expect(schliessen).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape in der Rückfrage heißt weiter bearbeiten, der Fokus kehrt ins Feld zurück", () => {
    render(<Formular schliessen={() => {}} />);
    tippe("Name");
    escape();
    escape();
    expect(rueckfrage()).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });

  it("merkt sich auch eine Wahl ohne Eingabefeld", () => {
    render(<Formular schliessen={() => {}} />);
    klick("B");
    escape();
    expect(rueckfrage()).not.toBeNull();
  });

  it("schließt ohne Rückfrage, wenn die Seite selbst nach dem Speichern schließt", () => {
    const schliessen = vi.fn();
    render(<Formular schliessen={schliessen} />);
    tippe("Name");
    klick("Speichern");
    expect(rueckfrage()).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("behandelt Eingaben nach geändertem Speicherstand als gesichert", () => {
    const schliessen = vi.fn();
    const { rerender } = render(<Formular schliessen={schliessen} gespeichert={0} />);
    tippe("Name");
    rerender(<Formular schliessen={schliessen} gespeichert={1} />);
    escape();
    expect(schliessen).toHaveBeenCalledOnce();
  });

  it("folgt der Angabe der Seite, ob etwas offen ist", () => {
    const schliessen = vi.fn();
    render(<Formular schliessen={schliessen} ungespeichert />);
    escape();
    expect(rueckfrage()).not.toBeNull();
    expect(schliessen).not.toHaveBeenCalled();
  });
});

describe("Reine Ansichten", () => {
  it("Suche und Filter lösen keine Rückfrage aus, der Fuß zeigt „Schließen“", () => {
    const schliessen = vi.fn();
    render(
      <Seitenpanel titel="Ansicht" onSchliessen={schliessen}>
        <Feld label="Ohne Formular" />
        <form role="search">
          <Feld label="Suche" />
        </form>
      </Seitenpanel>,
    );
    tippe("Ohne Formular");
    tippe("Suche");
    klick("Schließen");
    expect(schliessen).toHaveBeenCalledOnce();
  });

  it("schützt mit „alle“ auch Eingaben ohne Formular", () => {
    const schliessen = vi.fn();
    render(
      <Dialog titel="Auswahl" verwerfschutz="alle" onSchliessen={schliessen}>
        <Feld label="Wert" />
      </Dialog>,
    );
    tippe("Wert");
    escape();
    expect(rueckfrage()).not.toBeNull();
  });
});
