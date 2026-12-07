import { useEffect, useMemo, useState } from "react";
import { byGerman, personName } from "../engine";
import { Seg } from "./components";
import type { AppState, AthleteGroup } from "./store";

interface GaAthleteItem {
  id: string;
  firstName: string;
  lastName: string;
}
interface GroupsResponse {
  endpoint: string | null;
  groups: AthleteGroup[];
  fields: string[];
  tried: string[];
}

/**
 * Auswahl, wessen Daten aus GymAware geholt werden:
 * alle, einzelne Personen (Suche) oder Gruppen (aus GymAware oder selbst angelegt).
 */
export function AthletePicker({ app }: { app: AppState }) {
  const { state, update } = app;
  const [athletes, setAthletes] = useState<GaAthleteItem[] | null>(null);
  const [gaGroups, setGaGroups] = useState<GroupsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [groupName, setGroupName] = useState("");
  const scope = state.syncScope;
  const selected = useMemo(() => new Set(state.syncAthletes), [state.syncAthletes]);

  useEffect(() => {
    if (scope !== "select" || athletes) return;
    fetch("./api/gymaware/athletes")
      .then((r) => (r.ok ? r.json() : r.json().then((b) => Promise.reject(new Error(b.error ?? `Fehler ${r.status}`)))))
      .then((b) => setAthletes(b.athletes), (e) => setLoadError(String(e.message ?? e)));
    fetch("./api/gymaware/groups")
      .then((r) => (r.ok ? r.json() : null))
      .then(setGaGroups, () => setGaGroups(null));
  }, [scope, athletes]);

  const named = useMemo(
    () =>
      (athletes ?? [])
        .map((a) => ({ id: a.id, name: personName(a.firstName, a.lastName) || "(ohne Namen)" }))
        .sort((a, b) => byGerman(a.name, b.name)),
    [athletes],
  );
  const nameOf = useMemo(() => new Map(named.map((a) => [a.id, a.name])), [named]);
  const q = query.trim().toLowerCase();
  const hits = q ? named.filter((a) => a.name.toLowerCase().includes(q)) : named;

  const setSel = (ids: Iterable<string>) => update({ syncAthletes: [...new Set(ids)] });
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSel(next);
  };
  const addGroup = (g: AthleteGroup) => setSel([...selected, ...g.members]);
  const groupActive = (g: AthleteGroup) => g.members.length > 0 && g.members.every((m) => selected.has(m));
  const saveGroup = () => {
    const name = groupName.trim();
    if (!name || !selected.size) return;
    update((s) => ({ groups: [...s.groups.filter((g) => g.name !== name), { id: `own-${Date.now()}`, name, members: [...selected], names: [...selected].map((id) => nameOf.get(id) ?? "").filter(Boolean) }] }));
    setGroupName("");
  };

  return (
    <div className="picker">
      <Seg
        label="Wessen Daten?"
        value={scope}
        onChange={(v) => update({ syncScope: v })}
        options={[
          ["all", "Alle Athlet:innen"],
          ["select", "Auswahl"],
        ]}
      />
      {scope === "select" && (
        <div className="picker-body">
          {loadError && <p className="msg err">Athlet:innen konnten nicht geladen werden: {loadError}</p>}
          {!athletes && !loadError && <p className="hint">Athlet:innen werden aus GymAware geladen …</p>}
          {athletes && (
            <>
              <div className="picker-groups">
                <span className="hint">Gruppen:</span>
                {gaGroups?.groups
                  .filter((g) => g.members.length)
                  .map((g) => (
                    <button key={g.id} className={`chip${groupActive(g) ? " on" : ""}`} onClick={() => addGroup(g)} title="Gruppe aus GymAware">
                      {g.name} <span className="muted">{g.members.length}</span>
                    </button>
                  ))}
                {state.groups.map((g) => (
                  <span key={g.id} className={`chip own${groupActive(g) ? " on" : ""}`}>
                    <button className="chip-main" onClick={() => addGroup(g)} title="Eigene Gruppe">
                      {g.name} <span className="muted">{g.members.length}</span>
                    </button>
                    <button
                      className="chip-x"
                      aria-label={`Gruppe ${g.name} löschen`}
                      title="Gruppe löschen"
                      onClick={() => update((s) => ({ groups: s.groups.filter((x) => x.id !== g.id) }))}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {!state.groups.length && !gaGroups?.groups.some((g) => g.members.length) && (
                  <span className="hint">noch keine – Personen auswählen und unten als Gruppe speichern</span>
                )}
              </div>

              <div className="picker-search">
                <input type="search" placeholder="Name suchen …" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Athlet:in suchen" />
                <button className="linkbtn" onClick={() => setSel([...selected, ...hits.map((h) => h.id)])} disabled={!hits.length}>
                  {q ? `alle ${hits.length} Treffer auswählen` : "alle auswählen"}
                </button>
                <button className="linkbtn" onClick={() => setSel([])} disabled={!selected.size}>
                  Auswahl leeren
                </button>
              </div>
              <ul className="picker-list">
                {hits.slice(0, 300).map((a) => (
                  <li key={a.id}>
                    <label>
                      <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                      {a.name}
                    </label>
                  </li>
                ))}
                {hits.length > 300 && <li className="hint">… {hits.length - 300} weitere, bitte Suche eingrenzen</li>}
                {!hits.length && <li className="hint">Kein Treffer.</li>}
              </ul>

              <p className="picker-sum">
                <strong>{selected.size}</strong> {selected.size === 1 ? "Person" : "Personen"} ausgewählt
                {selected.size > 0 && selected.size <= 8 && `: ${[...selected].map((id) => nameOf.get(id) ?? "?").join(", ")}`}
              </p>
              <div className="picker-save">
                <input
                  type="text"
                  placeholder="Name der Gruppe, z. B. Kader U18"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && saveGroup()}
                />
                <button className="btn" onClick={saveGroup} disabled={!groupName.trim() || !selected.size}>
                  Auswahl als Gruppe speichern
                </button>
              </div>
              {gaGroups && !gaGroups.endpoint && (
                <p className="hint">
                  Gruppen aus GymAware konnten nicht gelesen werden ({gaGroups.tried.join("; ")}). Eigene Gruppen funktionieren
                  trotzdem.
                </p>
              )}
              {gaGroups?.endpoint && gaGroups.groups.length > 0 && !gaGroups.groups.some((g) => g.members.length) && (
                <p className="hint">
                  GymAware liefert {gaGroups.groups.length} Gruppen, aber ohne erkennbare Mitglieder (Felder: {gaGroups.fields.join(", ")}).
                  Eigene Gruppen funktionieren trotzdem.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
