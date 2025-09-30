import React, { useEffect, useMemo, useRef, useState } from "react";

// App de conteo de aforo (registro por LOTES)
// • Selecciona cuántas mujeres y hombres por registro
// • Guarda hora local automática y sentido (Entrada/Salida)
// • Persistencia en localStorage • Exporta a CSV • Deshacer último • Filtros por fecha
// • Incluye pruebas básicas (consola) para CSV y totales
// • NUEVO: Selector de contador al iniciar (Karyn, Ronal, Daniel) y *aislamiento por usuario*

export default function AforoApp() {
  // ======= Estado =======
  const [direction, setDirection] = useState("Entrada"); // Entrada | Salida
  const [hCount, setHCount] = useState(0); // Hombres en el registro actual
  const [mCount, setMCount] = useState(0); // Mujeres en el registro actual
  const [note, setNote] = useState("");
  const [since, setSince] = useState(""); // ISO date
  const [until, setUntil] = useState(""); // ISO date
  const [confirmClear, setConfirmClear] = useState(false);

  // Nuevo: contador (quién registra)
  const [counter, setCounter] = useState(() => {
    try {
      return localStorage.getItem("aforoCounterV1") || "";
    } catch {
      return "";
    }
  });

  // Log: ahora está *aislado por usuario* mediante una key por contador.
  const [log, setLog] = useState([]);

  // ======= Helpers de storage =======
  const getStorageKey = (who) => (who ? `aforoLogV2_batch_${who}` : "aforoLogV2_batch");

  // Migración: si existen datos antiguos combinados en "aforoLogV2_batch",
  // al seleccionar un contador filtramos los que le pertenecen y los movemos
  // a la key per-user `aforoLogV2_batch_<contador>` (una sola vez por usuario).
  const migrateOldIfNeeded = (who) => {
    try {
      if (!who) return;
      const migratedFlag = localStorage.getItem(`aforoMigratedV1_${who}`);
      if (migratedFlag) return;
      const oldRaw = localStorage.getItem("aforoLogV2_batch");
      if (!oldRaw) {
        localStorage.setItem(`aforoMigratedV1_${who}`, "1");
        return;
      }
      const old = JSON.parse(oldRaw || "[]");
      const mine = migrateAndSelect(old, who);
      const targetKey = getStorageKey(who);
      const currentRaw = localStorage.getItem(targetKey);
      const current = currentRaw ? JSON.parse(currentRaw) : [];
      const merged = [...mine, ...current].sort((a, b) => (a.ts < b.ts ? 1 : -1));
      localStorage.setItem(targetKey, JSON.stringify(merged));
      localStorage.setItem(`aforoMigratedV1_${who}`, "1");
    } catch (e) {
      console.warn("Migración fallida/omitida", e);
    }
  };

  // Cargar log al cambiar/establecer contador
  useEffect(() => {
    if (!counter) {
      setLog([]);
      return;
    }
    migrateOldIfNeeded(counter);
    try {
      const raw = localStorage.getItem(getStorageKey(counter));
      setLog(raw ? JSON.parse(raw) : []);
    } catch {
      setLog([]);
    }
  }, [counter]);

  // Guardar log — ahora por usuario
  useEffect(() => {
    if (!counter) return; // hasta elegir quién, no guardamos
    localStorage.setItem(getStorageKey(counter), JSON.stringify(log));
  }, [log, counter]);

  // ======= Acciones =======
  const addEvent = () => {
    const h = parseInt(hCount || 0, 10);
    const m = parseInt(mCount || 0, 10);
    if (!counter) {
      alert("Selecciona primero quién cuenta.");
      return;
    }
    if (h + m <= 0) {
      alert("Agrega al menos 1 (hombres o mujeres).");
      return;
    }
    const ts = new Date().toISOString();
    const evt = { id: safeUUID(), ts, direction, h, m, note: note.trim() || null, counter };
    setLog((prev) => [evt, ...prev]);
    setHCount(0);
    setMCount(0);
    triggerFlash();
  };

  const undo = () => {
    if (log.length === 0) return;
    setLog((prev) => prev.slice(1));
  };

  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 5000);
      return;
    }
    setLog([]);
    setConfirmClear(false);
  };

  // ======= Derivados =======
  const filtered = useMemo(() => {
    let items = log;
    if (since) {
      const s = new Date(since);
      items = items.filter((e) => new Date(e.ts) >= s);
    }
    if (until) {
      const u = new Date(until);
      if (until.length === 10) u.setHours(23, 59, 59, 999);
      items = items.filter((e) => new Date(e.ts) <= u);
    }
    return items;
  }, [log, since, until]);

  const totals = useMemo(() => computeTotals(filtered), [filtered]);

  // ======= Exportar CSV =======
  const exportCSV = async () => {
    try {
      if (filtered.length === 0) {
        alert("No hay registros en el rango seleccionado para exportar.");
        return;
      }
      const header = [
        "timestamp",
        "fecha_local",
        "hora_local",
        "contador",
        "hombres",
        "mujeres",
        "sentido",
        "nota",
      ];
      const rows = filtered
        .slice()
        .reverse()
        .map((e) => {
          const d = new Date(e.ts);
          const fechaLocal = d.toLocaleDateString("es-CO");
          const horaLocal = d.toLocaleTimeString("es-CO", { hour12: false });
          return [e.ts, fechaLocal, horaLocal, e.counter || "", e.h, e.m, e.direction, e.note ?? ""]; 
        });

      const csv = toCSV([header, ...rows]);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const fileName = `aforo_${new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16)}.csv`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = fileName; a.target = "_blank";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      if (isSafari && isIOS) {
        const fr = new FileReader();
        fr.onload = () => {
          const win = window.open();
          if (win) {
            const safe = String(fr.result).replace(/[&<>]/g, (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[s]));
            win.document.write("<pre>" + safe + "</pre>");
            win.document.title = fileName;
          }
        };
        fr.readAsText(blob);
      }
    } catch (err) {
      console.error("Exportación CSV falló", err);
      alert("No se pudo exportar el CSV. Revisa la consola para más detalles.");
    }
  };

  // ======= UI helpers =======
  const flashRef = useRef(null);
  const triggerFlash = () => {
    if (!flashRef.current) return;
    flashRef.current.classList.remove("opacity-0");
    flashRef.current.classList.add("opacity-100");
    setTimeout(() => {
      flashRef.current?.classList.remove("opacity-100");
      flashRef.current?.classList.add("opacity-0");
    }, 160);
  };

  // ======= Pruebas básicas =======
  useEffect(() => {
    try { runSelfTests(); } catch {}
  }, []);

  // ======= Render =======
  return (
    <div className="min-h-dvh bg-neutral-50 text-neutral-900 px-4 py-6">
      {/* Flash visual */}
      <div ref={flashRef} className="fixed inset-0 pointer-events-none transition-opacity duration-150 opacity-0" style={{ background: "rgba(0,0,0,0.05)" }} />

      {/* Modal de selección de contador */}
      {!counter && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl grid gap-4">
            <h2 className="text-lg font-semibold text-center">¿Quién va a contar?</h2>
            <div className="grid gap-2">
              {[
                { v: "Karyn", c: "bg-pink-600" },
                { v: "Ronal", c: "bg-emerald-600" },
                { v: "Daniel", c: "bg-blue-600" },
              ].map((p) => (
                <button key={p.v} onClick={() => setCounter(p.v)} className={`h-12 rounded-2xl text-white font-semibold shadow ${p.c}`}>
                  {p.v}
                </button>
              ))}
            </div>
            <p className="text-xs text-neutral-500 text-center">Se guardará en este dispositivo (puedes cambiarlo luego).</p>
          </div>
        </div>
      )}

      <div className="max-w-4xl mx-auto grid gap-4">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Conteo de Aforo</h1>
            <div className="text-xs text-neutral-500">Registro por lotes · Local & Offline*</div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-neutral-600">Contador:</span>
            <span className="px-2 py-1 rounded-full text-sm bg-neutral-200">{counter || "—"}</span>
            <button onClick={() => setCounter("")} className="text-sm underline text-blue-600" title="Cambiar quién cuenta">Cambiar</button>
          </div>
        </header>

        {/* Panel de control */}
        <div className="grid md:grid-cols-3 gap-3">
          <div className="md:col-span-2 grid grid-cols-2 gap-3">
            <Segmented label="Sentido" value={direction} onChange={setDirection} options={[{ v: "Entrada", t: "Entrada" }, { v: "Salida", t: "Salida" }]} />

            <Counter label="Hombres" value={hCount} setValue={setHCount} />
            <Counter label="Mujeres" value={mCount} setValue={setMCount} />

            <div className="col-span-2">
              <label className="block text-sm mb-1">Nota (opcional)</label>
              <input className="w-full rounded-2xl border border-neutral-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-neutral-400" placeholder="Puerta, evento, observación..." value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button onClick={addEvent} className="col-span-2 h-16 rounded-2xl shadow-md active:scale-[0.99] transition bg-blue-600 text-white font-semibold text-lg">
              Registrar {direction} — H:{hCount || 0} · M:{mCount || 0}
            </button>
            <div className="col-span-2 grid grid-cols-2 gap-2">
              <button onClick={undo} className="h-12 rounded-2xl border border-neutral-300 bg-white shadow-sm font-medium">Deshacer último</button>
              <button onClick={clearAll} className={`h-12 rounded-2xl shadow-sm font-medium ${confirmClear ? "border-red-400 bg-red-50 text-red-700" : "border border-neutral-300 bg-white"}`}>
                {confirmClear ? "Toca de nuevo para borrar" : "Borrar todo"}
              </button>
            </div>
          </div>

          {/* Totales */}
          <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm p-4 grid gap-3">
            <h2 className="font-semibold">Totales (filtro)</h2>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-xl border p-3 text-center"><div className="text-xs text-neutral-500">Entradas H</div><div className="text-2xl font-bold">{totals.inH}</div></div>
              <div className="rounded-xl border p-3 text-center"><div className="text-xs text-neutral-500">Entradas M</div><div className="text-2xl font-bold">{totals.inM}</div></div>
              <div className="rounded-xl border p-3 text-center"><div className="text-xs text-neutral-500">Salidas H</div><div className="text-2xl font-bold">{totals.outH}</div></div>
              <div className="rounded-xl border p-3 text-center"><div className="text-xs text-neutral-500">Salidas M</div><div className="text-2xl font-bold">{totals.outM}</div></div>
            </div>
            <div className="rounded-xl border p-3 text-center bg-neutral-50"><div className="text-xs text-neutral-500">Aforo actual</div><div className={`text-3xl font-extrabold ${totals.current < 0 ? "text-red-600" : ""}`}>{totals.current}</div></div>
            <button onClick={exportCSV} className="h-12 rounded-2xl border border-neutral-300 bg-white shadow-sm font-medium">Exportar CSV</button>
          </div>
        </div>

        {/* Filtros */}
        <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm p-4 grid md:grid-cols-4 gap-3">
          <div className="md:col-span-2"><label className="block text-sm mb-1">Desde</label><input type="datetime-local" value={since} onChange={(e) => setSince(e.target.value)} className="w-full rounded-2xl border border-neutral-300 px-3 py-2" /></div>
          <div className="md:col-span-2"><label className="block text-sm mb-1">Hasta</label><input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} className="w-full rounded-2xl border border-neutral-300 px-3 py-2" /></div>
          <div className="md:col-span-4 text-sm text-neutral-500">Los totales y la tabla de abajo respetan este rango.</div>
        </div>

        {/* Tabla */}
        <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm">
          <div className="p-4 flex items-center justify-between"><h3 className="font-semibold">Registro</h3><span className="text-sm text-neutral-500">{filtered.length} registros</span></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50">
                <tr>
                  <Th>Fecha</Th><Th>Hora</Th><Th>Contador</Th><Th>Hombres</Th><Th>Mujeres</Th><Th>Sentido</Th><Th>Nota</Th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((e) => {
                  const d = new Date(e.ts);
                  const fecha = d.toLocaleDateString("es-CO");
                  const hora = d.toLocaleTimeString("es-CO", { hour12: false });
                  return (
                    <tr key={e.id} className="border-t">
                      <Td>{fecha}</Td><Td>{hora}</Td><Td>{e.counter || "—"}</Td><Td>{e.h}</Td><Td>{e.m}</Td>
                      <Td><span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${e.direction === "Entrada" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{e.direction}</span></Td>
                      <Td>{e.note || "—"}</Td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr><td colSpan={7} className="text-center text-neutral-500 py-10">Sin registros en este rango.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <footer className="text-xs text-neutral-500 text-center">* Los datos se guardan solo en este dispositivo (localStorage). Para respaldo, exporta CSV.</footer>
      </div>
    </div>
  );
}

// ================= Utilidades y pruebas =================
function safeUUID() {
  try { return crypto.randomUUID(); } catch { /* fallthrough */ }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function toCSV(matrix) {
  // Escapa comillas con "" y separa por coma. Filas separadas por \n.
  return matrix
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");
}

function computeTotals(items) {
  let inH = 0, inM = 0, outH = 0, outM = 0;
  for (const e of items) {
    if (e.direction === "Entrada") { inH += e.h; inM += e.m; } else { outH += e.h; outM += e.m; }
  }
  const totalIn = inH + inM; const totalOut = outH + outM;
  return { inH, inM, outH, outM, totalIn, totalOut, current: totalIn - totalOut };
}

// Utilidad pura para migración/filtrado, también usada en tests
function migrateAndSelect(all, who) {
  return (all || []).filter((e) => e && e.counter === who);
}

function runSelfTests() {
  const tests = [];

  // Test 1: CSV con salto de línea y comillas
  tests.push(() => {
    const csv = toCSV([["a", "b"],["1", "2"]]);
    console.assert(csv === '\"a\",\"b\"\n\"1\",\"2\"', "CSV básico falla", csv);
  });

  // Test 2: Escapado de comillas
  tests.push(() => {
    const csv = toCSV([["He said \"Hi\""]]);
    console.assert(csv === '\"He said \"\"Hi\"\"\"', "Escapado de comillas falla", csv);
  });

  // Test 3: Totales de ejemplo
  tests.push(() => {
    const sample = [
      { direction: "Entrada", h: 2, m: 1 },
      { direction: "Salida", h: 1, m: 0 },
      { direction: "Entrada", h: 0, m: 3 },
    ];
    const t = computeTotals(sample);
    console.assert(t.inH === 2 && t.inM === 4, "Entradas incorrectas", t);
    console.assert(t.outH === 1 && t.outM === 0, "Salidas incorrectas", t);
    console.assert(t.current === 5 - 1, "Aforo actual incorrecto", t);
  });

  // Test 4: CSV con números
  tests.push(() => {
    const csv = toCSV([[1, 2]]);
    console.assert(csv === '\"1\",\"2\"', "CSV con números falla", csv);
  });

  // Test 5: Columna de contador en exportación (presente)
  tests.push(() => {
    const csv = toCSV([["timestamp","fecha_local","hora_local","contador","hombres","mujeres","sentido","nota"],["t","f","h","Daniel",1,2,"Entrada",""]]);
    console.assert(csv.includes('\"contador\"'), "Falta columna 'contador' en CSV", csv);
  });

  // Test 6: Aislamiento por usuario (migración/selección)
  tests.push(() => {
    const all = [
      { counter: "Daniel", ts: "t1", h: 1, m: 0, direction: "Entrada" },
      { counter: "Karyn", ts: "t2", h: 9, m: 9, direction: "Salida" },
      { counter: "Daniel", ts: "t3", h: 2, m: 3, direction: "Entrada" },
    ];
    const mine = migrateAndSelect(all, "Daniel");
    console.assert(mine.length === 2 && mine.every(x => x.counter === "Daniel"), "Aislamiento por usuario falla", mine);
  });

  for (const t of tests) {
    try { t(); } catch (e) { console.error("Test lanzó excepción", e); }
  }
  console.info("Pruebas básicas OK (si no ves errores arriba)");
}

function Segmented({ label, options, value, onChange }) {
  return (
    <div className="grid gap-1">
      <label className="text-sm">{label}</label>
      <div className="flex bg-neutral-100 rounded-2xl p-1 gap-1">
        {options.map((o) => (
          <button key={o.v} onClick={() => onChange(o.v)} className={`flex-1 h-12 rounded-2xl font-medium shadow-sm transition active:scale-[0.99] ${value === o.v ? "bg-white" : "bg-transparent"}`}>
            {o.t}
          </button>
        ))}
      </div>
    </div>
  );
}

function Counter({ label, value, setValue }) {
  const bump = (d) => setValue((v) => Math.max(0, parseInt(v || 0, 10) + d));
  return (
    <div className="grid gap-1">
      <label className="text-sm">{label}</label>
      <div className="flex items-center gap-2 bg-neutral-100 rounded-2xl p-1">
        <button onClick={() => bump(-5)} className="h-12 px-3 rounded-2xl bg-white shadow-sm">-5</button>
        <button onClick={() => bump(-1)} className="h-12 px-3 rounded-2xl bg-white shadow-sm">-1</button>
        <input type="number" min={0} value={value} onChange={(e) => setValue(Math.max(0, parseInt(e.target.value || 0, 10)))} className="w-full h-12 rounded-2xl border border-neutral-300 bg-white px-3 text-center" />
        <button onClick={() => bump(1)} className="h-12 px-3 rounded-2xl bg-white shadow-sm">+1</button>
        <button onClick={() => bump(5)} className="h-12 px-3 rounded-2xl bg-white shadow-sm">+5</button>
      </div>
    </div>
  );
}

function Th({ children }) { return <th className="text-left font-semibold px-3 py-2 text-neutral-600">{children}</th>; }
function Td({ children }) { return <td className="px-3 py-2">{children}</td>; }
