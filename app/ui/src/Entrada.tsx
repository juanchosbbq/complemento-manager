import { useEffect, useState } from 'react';
import { api, getToken, nombreMes, post } from './api';
import { compartirDrive, descargarPdf, docVisita } from './pdf';

type Props = {
  localId: string;
  periodoId: string;
  meses: string[];
  datos: any;
  modelo: any;
  catalogo: any[];
  nombre: string;
  onCambio: () => void;
  /** Trimestre con los pagos cerrados: se ven los datos, no se tocan. */
  soloLectura?: boolean;
};

function useEnvio(onCambio: () => void) {
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const enviar = async (ruta: string, body: any, ok = 'Guardado.', method = 'POST') => {
    setMsg(null);
    try {
      const r = await api(ruta, { method, body });
      setMsg({
        tipo: 'ok',
        texto:
          typeof r?.importadas === 'number'
            ? `${ok} ${r.importadas} mes(es) importado(s).${r.columnasNoEncontradas?.length ? ' Columnas no encontradas: ' + r.columnasNoEncontradas.join(', ') : ''}`
            : ok,
      });
      onCambio();
    } catch (e: any) {
      setMsg({ tipo: 'error', texto: e.message });
    }
  };
  const Msg = () => (msg ? <div className={msg.tipo}>{msg.texto}</div> : null);
  return { enviar, Msg };
}

const n = (v: string) => (v === '' ? null : Number(v));

export function Entrada(p: Props) {
  const [tab, setTab] = useState('ventas');
  const tabs: [string, string][] = [
    ['ventas', 'Ventas y reseñas'],
    ['uber', 'Uber Eats'],
    ['visita', 'Hallazgos Visitas'],
    ['ficha', 'Cliente misterioso'],
    ['direccion', 'Dirección'],
    ['puertas', 'Puertas y situaciones especiales'],
    ['config', 'Configuración'],
    ['historial', 'Historial y copia'],
  ];
  return (
    <>
      <div className="pestanas">
        {tabs.map(([k, t]) => (
          <button key={k} className={tab === k ? 'activa' : ''} onClick={() => setTab(k)}>
            {t}
          </button>
        ))}
      </div>
      <fieldset disabled={p.soloLectura} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {tab === 'ventas' && <Meses {...p} />}
        {tab === 'uber' && <Uber {...p} />}
        {tab === 'visita' && <Visita {...p} />}
        {tab === 'ficha' && <Ficha {...p} />}
        {tab === 'direccion' && <Direccion {...p} />}
        {tab === 'puertas' && <Puertas {...p} />}
        {tab === 'config' && <Config {...p} />}
      </fieldset>
      {tab === 'historial' && <Historial {...p} />}
    </>
  );
}

function Meses({ localId, periodoId, meses, datos, onCambio }: Props) {
  const { enviar, Msg } = useEnvio(onCambio);
  const [mes, setMes] = useState(meses[0]);
  const ex = datos.meses.find((m: any) => m.mes === mes) ?? {};
  const [f, setF] = useState<any>(null);
  const v = f ?? ex;
  const set = (k: string, val: any) => setF({ ...v, [k]: val });
  const reales: [string, string, string][] = [
    ['facturacion_real', 'Facturación neta del mes (€)', 'Revo, sin IVA. Se acumula para el KPI 1.'],
    [
      'ticket_medio',
      'Ticket medio del mes (€)',
      'El que da Revo o el que calculéis fuera. El del trimestre se calcula ponderando por facturación.',
    ],
    [
      'productos_penetracion',
      'Producto estratégico (% de la facturación)',
      'Peso de la categoría estratégica sobre la facturación del mes.',
    ],
    ['resenas_volumen', 'Reseñas recibidas en el mes (nº)', 'Joombo. Se acumulan para el KPI 4a.'],
    ['resenas_nota_media', 'Nota media de las reseñas del mes (1–5)', 'Se pondera por el nº de reseñas para la nota del trimestre.'],
  ];
  const Campo = ([k, t, ayuda]: [string, string, string]) => (
    <label key={k}>
      {t}
      <input type="number" step="any" value={v[k] ?? ''} onChange={e => set(k, n(e.target.value))} />
      <span className="small muted">{ayuda}</span>
    </label>
  );
  return (
    <section className="panel">
      <h2>Ventas y reseñas — dato mensual</h2>
      <p className="small muted">
        El objetivo es trimestral y está en Configuración, en las unidades de la carta (€, € y nº de reseñas). Aquí solo se cargan los datos
        reales de cada mes al cerrarlo. {ex.origen && <span className="chip">{ex.origen}</span>}
        {ex.autor && <span className="chip">{ex.autor}</span>}
      </p>
      <div className="form" style={{ marginBottom: 12 }}>
        <label>
          Mes
          <select
            value={mes}
            onChange={e => {
              setMes(e.target.value);
              setF(null);
            }}
          >
            {meses.map(m => (
              <option key={m} value={m}>
                {nombreMes(m)} {m.slice(0, 4)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <h3>Datos reales del mes</h3>
      <div className="form" style={{ marginBottom: 18 }}>
        {reales.map(Campo)}
      </div>
      <h3>
        Meta volante del mes <span className="muted small">(opcional)</span>
      </h3>
      <p className="small muted">
        No es un objetivo: el que cuenta es el del trimestre. Sirve solo para repartirlo entre los meses en el seguimiento a fecha — en Q4
        importa, porque diciembre pesa mucho más que octubre. Si se deja vacío, se reparte a partes iguales.
      </p>
      <div className="form">
        <label>
          Facturación prevista del mes (€)
          <input
            type="number"
            step="any"
            value={v.prevision_facturacion ?? ''}
            onChange={e => set('prevision_facturacion', n(e.target.value))}
          />
        </label>
        <label>
          Reseñas previstas del mes (nº)
          <input type="number" step="any" value={v.prevision_resenas ?? ''} onChange={e => set('prevision_resenas', n(e.target.value))} />
        </label>
        <div className="ancho">
          <button className="btn" onClick={() => enviar(`mes/${localId}/${periodoId}`, { ...v, mes })}>
            Guardar {nombreMes(mes)}
          </button>
        </div>
      </div>
      <Msg />
      {datos.meses.length > 0 && (
        <table style={{ marginTop: 16 }}>
          <thead>
            <tr>
              <th>Mes</th>
              <th className="n">Facturación</th>
              <th className="n">Ticket medio</th>
              <th className="n">Producto estr.</th>
              <th className="n">Reseñas</th>
              <th className="n">Nota</th>
              <th className="n">Previsión</th>
            </tr>
          </thead>
          <tbody>
            {datos.meses.map((m: any) => (
              <tr key={m.mes}>
                <td>{nombreMes(m.mes)}</td>
                <td className="n">{m.facturacion_real ?? '—'}</td>
                <td className="n">{m.ticket_medio ?? '—'}</td>
                <td className="n">{m.productos_penetracion ?? '—'}</td>
                <td className="n">{m.resenas_volumen ?? '—'}</td>
                <td className="n">{m.resenas_nota_media ?? '—'}</td>
                <td className="n">{m.prevision_facturacion ?? <span className="muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Uber({ localId, periodoId, meses, datos, onCambio }: Props) {
  const { enviar, Msg } = useEnvio(onCambio);
  const [mes, setMes] = useState(meses[0]);
  const ex = datos.uber.find((m: any) => m.mes === mes) ?? {};
  const [f, setF] = useState<any>(null);
  const v = f ?? ex;
  const set = (k: string, val: any) => setF({ ...v, [k]: val });
  const campos: [string, string, string][] = [
    ['pedidos', 'Pedidos del mes', 'Para ponderar los meses entre sí.'],
    ['inaccurate_rate', 'Inaccurate Orders Rate (%)', 'KPI 7 · Precisión del pedido.'],
    ['food_quality_rate', 'Food Taste or Quality Issues (%)', 'KPI 8 · lo único que se imputa a cocina.'],
    ['online_rate', 'Online Rate (%)', 'KPI 9 · binario: ≥ objetivo cumple, si no, 0 (salvo parada justificada).'],
    ['rating', 'Rating del periodo (1–5)', 'KPI 5 · Feedback → Overview, no Operations.'],
  ];
  return (
    <section className="panel">
      <h2>Uber Eats Manager — corte por mes</h2>
      <p className="small muted">
        Performance → Operations, tienda y rango del mes (máximo 31 días por descarga). Nunca la cifra del panel de Operational Excellence,
        que es una media móvil. Los valores se teclean tal cual salen.
      </p>
      <div className="form">
        <label>
          Mes
          <select
            value={mes}
            onChange={e => {
              setMes(e.target.value);
              setF(null);
            }}
          >
            {meses.map(m => (
              <option key={m} value={m}>
                {nombreMes(m)} {m.slice(0, 4)}
              </option>
            ))}
          </select>
        </label>
        {campos.map(([k, t, ayuda]) => (
          <label key={k}>
            {t}
            <input type="number" step="any" value={v[k] ?? ''} onChange={e => set(k, n(e.target.value))} />
            <span className="small muted">{ayuda}</span>
          </label>
        ))}
        <div className="ancho">
          <button className="btn" onClick={() => enviar(`uber/${localId}/${periodoId}`, { ...v, mes })}>
            Guardar {nombreMes(mes)}
          </button>{' '}
          {ex.autor && (
            <span className="small muted">
              último: {ex.origen} · {ex.autor}
            </span>
          )}
        </div>
      </div>
      <Msg />
    </section>
  );
}

function Visita({ localId, periodoId, datos, catalogo, nombre, onCambio }: Props) {
  const nombreLocal = datos.configuracion?.localNombre ?? localId;
  const { enviar, Msg } = useEnvio(onCambio);
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [visitante, setVisitante] = useState(nombre);
  const [notas, setNotas] = useState('');
  const [hallazgos, setHallazgos] = useState<any[]>([]);
  const [cierres, setCierres] = useState<Record<number, boolean>>({});
  const abiertos: any[] = datos.hallazgosAbiertos ?? [];
  const texto = (h: any) => catalogo.find(c => c.linea_id === h.linea_id)?.texto ?? h.linea_id;
  return (
    <section className="panel">
      <h2>Hallazgos Visitas</h2>
      <p className="small muted">
        Misma taxonomía que el checklist. Un solo juicio por hallazgo: ¿debió detectarse en el último checklist? Lo que el Manager ya había
        reportado no penaliza nunca. Para el KPI 11 solo cuenta si se cierra en la visita inmediatamente siguiente; cerrarlo más tarde queda
        registrado, pero ya no puntúa.
      </p>
      <div className="form">
        <label>
          Fecha
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} />
        </label>
        <label>
          Visitante
          <input value={visitante} onChange={e => setVisitante(e.target.value)} />
        </label>
        <label className="ancho">
          Notas de la visita
          <textarea rows={2} value={notas} onChange={e => setNotas(e.target.value)} />
        </label>
      </div>
      {abiertos.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Hallazgos abiertos — ¿siguen abiertos hoy?</h3>
          {abiertos.map((h: any) => (
            <div className="fila-check" key={h.id}>
              <div>
                {texto(h)}{' '}
                <span className="muted">
                  · detectado el {h.fecha_deteccion} por {h.visitante}
                </span>
                {h.descripcion && <div className="small muted">{h.descripcion}</div>}
                {h.cerrado_en_siguiente === 0 && <span className="chip fuera">no se cerró en la visita siguiente</span>}
              </div>
              <label className="small">
                <input
                  type="radio"
                  name={'c' + h.id}
                  checked={cierres[h.id] === true}
                  onChange={() => setCierres({ ...cierres, [h.id]: true })}
                />{' '}
                cerrado
              </label>
              <span className="small">
                <label>
                  <input
                    type="radio"
                    name={'c' + h.id}
                    checked={cierres[h.id] === false}
                    onChange={() => setCierres({ ...cierres, [h.id]: false })}
                  />{' '}
                  sigue abierto
                </label>{' '}
                <button
                  className="btn sec peq"
                  title="Dejar de arrastrarlo (obra aplazada, falsa alarma…). No cambia lo ya puntuado."
                  onClick={() => {
                    const m = prompt('¿Por qué se archiva? (queda registrado)');
                    if (m !== null) enviar(`hallazgo/${localId}/${periodoId}/${h.id}`, { motivo: m }, 'Hallazgo archivado.');
                  }}
                >
                  Archivar
                </button>
              </span>
            </div>
          ))}
        </>
      )}
      <h3 style={{ marginTop: 14 }}>Hallazgos nuevos de hoy</h3>
      {hallazgos.map((h, i) => (
        <div className="form" key={i} style={{ marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid var(--linea)' }}>
          <label>
            Línea
            <select
              value={h.hoja + ':' + h.linea_id}
              onChange={e => {
                const [hoja, linea_id] = e.target.value.split(':');
                setHallazgos(hallazgos.map((x, j) => (j === i ? { ...x, hoja, linea_id } : x)));
              }}
            >
              {catalogo.map(c => (
                <option key={c.hoja + c.linea_id} value={c.hoja + ':' + c.linea_id}>
                  {c.hoja} · {c.texto}
                </option>
              ))}
            </select>
          </label>
          <label>
            Descripción
            <input
              value={h.descripcion}
              onChange={e => setHallazgos(hallazgos.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))}
            />
          </label>
          <label>
            <span>
              <input
                type="checkbox"
                checked={h.reportado_previamente}
                onChange={e => setHallazgos(hallazgos.map((x, j) => (j === i ? { ...x, reportado_previamente: e.target.checked } : x)))}
              />{' '}
              el Manager ya lo había reportado
            </span>
          </label>
          <label>
            <span>
              <input
                type="checkbox"
                checked={h.debio_detectarse}
                onChange={e => setHallazgos(hallazgos.map((x, j) => (j === i ? { ...x, debio_detectarse: e.target.checked } : x)))}
              />{' '}
              debió detectarse en el último checklist
            </span>
          </label>
          <button className="btn sec peq" onClick={() => setHallazgos(hallazgos.filter((_, j) => j !== i))}>
            Quitar
          </button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
        <button
          className="btn sec"
          onClick={() =>
            setHallazgos([
              ...hallazgos,
              {
                hoja: catalogo[0]?.hoja ?? 'A',
                linea_id: catalogo[0]?.linea_id ?? '',
                descripcion: '',
                reportado_previamente: false,
                debio_detectarse: true,
              },
            ])
          }
        >
          Añadir hallazgo
        </button>
        <button
          className="btn"
          onClick={() =>
            enviar(
              `visita/${localId}/${periodoId}`,
              {
                fecha,
                visitante,
                notas,
                hallazgos,
                cierres: Object.entries(cierres).map(([id, c]) => ({ hallazgo_id: Number(id), cerrado: c })),
              },
              'Visita registrada.',
            ).then(() => {
              setHallazgos([]);
              setCierres({});
              setNotas('');
            })
          }
        >
          Registrar visita
        </button>
      </div>
      <Msg />
      {datos.visitas.length > 0 && (
        <table style={{ marginTop: 14 }}>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Visitante</th>
              <th>Notas</th>
              <th>Hallazgos</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {[...datos.visitas].reverse().map((v: any) => (
              <tr key={v.id}>
                <td>{v.fecha}</td>
                <td>{v.visitante}</td>
                <td className="small">{v.notas || <span className="muted">—</span>}</td>
                <td>
                  {v.hallazgos.length === 0 ? (
                    <span className="muted">ninguno</span>
                  ) : (
                    v.hallazgos.map((h: any) => (
                      <div key={h.id} className="small">
                        {texto(h)}
                        {h.descripcion ? ` — ${h.descripcion}` : ''}
                        {h.reportado_previamente ? ' · reportado' : ''}
                        {!h.debio_detectarse ? ' · posterior al checklist' : ''}
                        {h.archivado
                          ? ' · archivado'
                          : h.cerrado_fecha
                            ? ` · cerrado el ${h.cerrado_fecha}${h.cerrado_en_siguiente === 1 ? ' (en la visita siguiente)' : ''}`
                            : ' · abierto'}
                      </div>
                    ))
                  )}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button
                    className="btn sec peq"
                    onClick={() => {
                      const fe = prompt('Fecha (AAAA-MM-DD)', v.fecha);
                      if (!fe) return;
                      const vi = prompt('Visitante', v.visitante) ?? v.visitante;
                      const no = prompt('Notas', v.notas ?? '') ?? v.notas;
                      enviar(`visita/${localId}/${periodoId}/${v.id}`, { fecha: fe, visitante: vi, notas: no }, 'Visita actualizada.');
                    }}
                  >
                    Editar
                  </button>{' '}
                  <button className="btn sec peq" onClick={() => descargarPdf(docVisita(v, catalogo, nombreLocal))}>
                    PDF
                  </button>{' '}
                  <button className="btn sec peq" onClick={() => compartirDrive(docVisita(v, catalogo, nombreLocal))}>
                    Drive
                  </button>{' '}
                  <button
                    className="btn sec peq"
                    onClick={() => {
                      if (confirm(`¿Borrar la visita del ${v.fecha} y sus ${v.hallazgos.length} hallazgo(s)?`))
                        enviar(`visita/${localId}/${periodoId}/${v.id}`, {}, 'Visita borrada.', 'DELETE');
                    }}
                  >
                    Borrar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Ficha({ localId, periodoId, datos, onCambio }: Props) {
  const { enviar, Msg } = useEnvio(onCambio);
  const [f, setF] = useState<any>({ fecha: new Date().toISOString().slice(0, 10), evaluador: '', sala: '', producto: '', detalle: '' });
  const ok = (x: string) => x === '' || (Number(x) >= 1 && Number(x) <= 10);
  return (
    <section className="panel">
      <h2>Cliente misterioso interno</h2>
      <p className="small muted">
        Ficha cerrada e idéntica para todos, rellenada antes de identificarse. Notas de 1 a 10 con un decimal. Producto solo si hubo
        consumición. Mínimo dos fichas por trimestre para que compute.
      </p>
      <div className="form">
        <label>
          Fecha
          <input type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} />
        </label>
        <label>
          Evaluador
          <input value={f.evaluador} onChange={e => setF({ ...f, evaluador: e.target.value })} placeholder="dirección o conocido" />
        </label>
        <label>
          Sala y experiencia (1–10)
          <input type="number" min={1} max={10} step={0.1} value={f.sala} onChange={e => setF({ ...f, sala: e.target.value })} />
        </label>
        <label>
          Producto (1–10, vacío si no hubo consumición)
          <input type="number" min={1} max={10} step={0.1} value={f.producto} onChange={e => setF({ ...f, producto: e.target.value })} />
        </label>
        <label className="ancho">
          Detalle
          <textarea
            rows={2}
            value={f.detalle}
            onChange={e => setF({ ...f, detalle: e.target.value })}
            placeholder="qué se vio, qué falló, qué destacó"
          />
        </label>
        <div className="ancho">
          <button
            className="btn"
            disabled={f.sala === '' || !ok(f.sala) || !ok(f.producto)}
            onClick={() =>
              enviar(
                `ficha/${localId}/${periodoId}`,
                {
                  ...f,
                  sala: Math.round(Number(f.sala) * 10) / 10,
                  producto: f.producto === '' ? null : Math.round(Number(f.producto) * 10) / 10,
                },
                'Ficha registrada.',
              ).then(() => setF({ ...f, sala: '', producto: '', detalle: '' }))
            }
          >
            Registrar ficha
          </button>
          {(!ok(f.sala) || !ok(f.producto)) && <span className="estado rojo small"> Las notas van de 1 a 10.</span>}
        </div>
      </div>
      <Msg />
      {datos.fichas.length > 0 && (
        <table style={{ marginTop: 14 }}>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Evaluador</th>
              <th className="n">Sala</th>
              <th className="n">Producto</th>
              <th>Detalle</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {datos.fichas.map((x: any) => (
              <tr key={x.id}>
                <td>{x.fecha}</td>
                <td>{x.evaluador}</td>
                <td className="n">{x.sala}</td>
                <td className="n">{x.producto ?? '—'}</td>
                <td className="small">{x.detalle || <span className="muted">—</span>}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button
                    className="btn sec peq"
                    onClick={() => {
                      const sa = prompt('Nota de sala (1–10)', String(x.sala));
                      if (sa === null) return;
                      const pr = prompt('Nota de producto (1–10, vacío si no hubo consumición)', x.producto ?? '');
                      const de = prompt('Detalle', x.detalle ?? '') ?? x.detalle;
                      enviar(
                        `ficha/${localId}/${periodoId}/${x.id}`,
                        { sala: Number(sa), producto: pr === null || pr === '' ? null : Number(pr), detalle: de },
                        'Ficha actualizada.',
                      );
                    }}
                  >
                    Editar
                  </button>{' '}
                  <button
                    className="btn sec peq"
                    onClick={() => {
                      if (confirm(`¿Borrar la ficha del ${x.fecha}?`))
                        enviar(`ficha/${localId}/${periodoId}/${x.id}`, {}, 'Ficha borrada.', 'DELETE');
                    }}
                  >
                    Borrar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function AjusteMantenimiento({ localId, periodoId, actual, onCambio }: any) {
  const { enviar, Msg } = useEnvio(onCambio);
  const [logro, setLogro] = useState<string>(actual?.logro ?? '');
  const [motivo, setMotivo] = useState<string>(actual?.motivo ?? '');
  const ok = Number(logro) >= 90 && Number(logro) <= 120;
  return (
    <section className="panel">
      <h2>Ajuste de Mantenimiento</h2>
      <p className="small muted">
        Fija el logro del bloque en el trimestre, sin cambiar los indicadores ni las vistas por mes. Va del 90 al 120 %: no puede apagar la
        llave. El Manager ve el ajuste y el motivo.
      </p>
      <div className="form">
        <label>
          Logro del bloque (%)
          <input type="number" min={90} max={120} step={0.1} value={logro} onChange={e => setLogro(e.target.value)} />
        </label>
        <label className="ancho">
          Motivo (obligatorio)
          <textarea rows={2} value={motivo} onChange={e => setMotivo(e.target.value)} />
        </label>
        <div className="ancho">
          <button
            className="btn"
            disabled={!ok || !motivo.trim()}
            onClick={() => enviar(`ajuste/${localId}/${periodoId}`, { logro: Number(logro), motivo }, 'Ajuste guardado.')}
          >
            Guardar ajuste
          </button>{' '}
          {actual && (
            <button
              className="btn sec"
              onClick={() =>
                enviar(`ajuste/${localId}/${periodoId}`, { logro: null }, 'Ajuste quitado.').then(() => {
                  setLogro('');
                  setMotivo('');
                })
              }
            >
              Quitar ajuste
            </button>
          )}
        </div>
      </div>
      <Msg />
    </section>
  );
}

function Direccion({ localId, periodoId, datos, onCambio }: Props) {
  const { enviar, Msg } = useEnvio(onCambio);
  const vacio = { tipo: 'REPORTE', descripcion: '', fecha_limite: '', fecha_cumplido: '' };
  const [c, setC] = useState<any>(vacio);
  const porEstado = datos.compromisosPorEstado; // desde Q1 2027: cumplido / no cumplido
  const evaluar = (id: number, estado: string | null) =>
    enviar(`compromiso/${localId}/${periodoId}`, { id, estado }, estado ? 'Compromiso evaluado.' : 'Compromiso sin evaluar.');
  const q = datos.cualitativa ?? {};
  const [nota, setNota] = useState<string>(q.nota ?? '');
  const [just, setJust] = useState<string>(q.justificacion ?? '');
  const notaOk = nota === '' || (Number(nota) >= 1 && Number(nota) <= 10);
  return (
    <>
      <section className="panel">
        <h2>Compromisos con dirección</h2>
        <p className="small muted">
          Iniciativas corporativas (KPI 12a) y reportes (KPI 12b), cada uno con su fecha límite.{' '}
          {porEstado
            ? 'Al vencer, márcalo como cumplido o no cumplido. Cumplido quiere decir hecho dentro del plazo. Mientras no lo evalúes no cuenta, y no se puede liquidar con alguno sin evaluar.'
            : 'Está en plazo si la fecha de cumplimiento no supera la límite.'}{' '}
          Las iniciativas se van acordando mes a mes durante el trimestre.
        </p>
        <div className="form">
          <label>
            Tipo
            <select value={c.tipo} onChange={e => setC({ ...c, tipo: e.target.value })}>
              <option value="REPORTE">Reporte</option>
              <option value="INICIATIVA">Iniciativa corporativa</option>
            </select>
          </label>
          <label>
            Descripción
            <input value={c.descripcion} onChange={e => setC({ ...c, descripcion: e.target.value })} />
          </label>
          <label>
            Fecha límite
            <input type="date" value={c.fecha_limite} onChange={e => setC({ ...c, fecha_limite: e.target.value })} />
          </label>
          {!porEstado && (
            <label>
              Cumplido el
              <input type="date" value={c.fecha_cumplido} onChange={e => setC({ ...c, fecha_cumplido: e.target.value })} />
            </label>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn"
              disabled={!c.descripcion || !c.fecha_limite}
              onClick={() =>
                enviar(
                  `compromiso/${localId}/${periodoId}`,
                  { ...c, fecha_cumplido: c.fecha_cumplido || null },
                  c.id ? 'Compromiso actualizado.' : 'Compromiso guardado.',
                ).then(() => setC(vacio))
              }
            >
              {c.id ? 'Guardar cambios' : 'Añadir'}
            </button>
            {c.id && (
              <button className="btn sec" onClick={() => setC(vacio)}>
                Cancelar
              </button>
            )}
          </div>
        </div>
        <Msg />
        {datos.compromisos.length > 0 && (
          <table style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Descripción</th>
                <th>Límite</th>
                <th>{porEstado ? 'Resultado' : 'Cumplido'}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {datos.compromisos.map((x: any) => (
                <tr key={x.id}>
                  <td>{x.tipo === 'REPORTE' ? 'Reporte' : 'Iniciativa'}</td>
                  <td>{x.descripcion}</td>
                  <td>{x.fecha_limite}</td>
                  <td>
                    {porEstado ? (
                      x.estado ? (
                        <span className={x.estado === 'CUMPLIDO' ? 'estado verde' : 'estado rojo'}>
                          {x.estado === 'CUMPLIDO' ? 'Cumplido' : 'No cumplido'}
                        </span>
                      ) : (
                        <span className="muted">sin evaluar</span>
                      )
                    ) : x.fecha_cumplido ? (
                      <span className={x.fecha_cumplido <= x.fecha_limite ? 'estado verde' : 'estado rojo'}>{x.fecha_cumplido}</span>
                    ) : (
                      <span className="muted">pendiente</span>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {porEstado &&
                      (x.estado ? (
                        <button className="btn sec peq" onClick={() => evaluar(x.id, null)}>
                          Deshacer
                        </button>
                      ) : (
                        <>
                          <button className="btn peq" onClick={() => evaluar(x.id, 'CUMPLIDO')}>
                            Cumplido
                          </button>{' '}
                          <button className="btn sec peq" onClick={() => evaluar(x.id, 'NO_CUMPLIDO')}>
                            No cumplido
                          </button>
                        </>
                      ))}{' '}
                    <button
                      className="btn sec peq"
                      onClick={() =>
                        setC({
                          id: x.id,
                          tipo: x.tipo,
                          descripcion: x.descripcion,
                          fecha_limite: x.fecha_limite,
                          fecha_cumplido: x.fecha_cumplido ?? '',
                        })
                      }
                    >
                      Editar
                    </button>{' '}
                    <button
                      className="btn sec peq"
                      onClick={() => {
                        if (confirm('¿Borrar este compromiso?'))
                          enviar(`compromiso/${localId}/${periodoId}/${x.id}`, {}, 'Compromiso borrado.', 'DELETE');
                      }}
                    >
                      Borrar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="panel">
        <h2>Valoración cualitativa de dirección (KPI 13)</h2>
        <p className="small muted">
          Nota de 1 a 10 con un decimal, igual que el cliente misterioso, con los mismos niveles que están en Configuración (por defecto 6 ·
          7 · 8 · 10). Se da por escrito al cierre del trimestre, con la justificación: anticipación, calidad del análisis, liderazgo del
          local completo, equipo y planificación. Hasta que se cargue, el KPI cuenta 0 y la vista lo marca como pendiente. Se puede reclamar
          como cualquier otro indicador.
        </p>
        <div className="form">
          <label>
            Nota (1–10)
            <input type="number" min={1} max={10} step={0.1} value={nota} onChange={e => setNota(e.target.value)} />
          </label>
          <label className="ancho">
            Justificación (obligatoria)
            <textarea
              rows={4}
              value={just}
              onChange={e => setJust(e.target.value)}
              placeholder="En qué se basa la nota, con ejemplos concretos del trimestre"
            />
          </label>
          <div className="ancho">
            <button
              className="btn"
              disabled={nota === '' || !notaOk || !just.trim()}
              onClick={() =>
                enviar(`cualitativa/${localId}/${periodoId}`, { nota: Number(nota), justificacion: just }, 'Valoración guardada.')
              }
            >
              Guardar valoración
            </button>
            {!notaOk && <span className="estado rojo small"> La nota va de 1 a 10.</span>}
            {q.evaluador && (
              <span className="small muted">
                {' '}
                · última: {q.nota} por {q.evaluador} el {String(q.ts).slice(0, 10)}
              </span>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function Puertas({ localId, periodoId, datos, modelo, onCambio }: Props) {
  const { enviar, Msg } = useEnvio(onCambio);
  const p = datos.puertas ?? {};
  const cfg = datos.configuracion.config ?? {};
  const [f, setF] = useState<any>({
    seguridad_alimentaria: p.seguridad_alimentaria ?? 1,
    reporting_semanas_en_plazo: p.reporting_semanas_en_plazo ?? '',
    control_caja: p.control_caja ?? 1,
    integridad: p.integridad ?? 1,
    notas: p.notas ?? '',
  });
  const [sit, setSit] = useState<any>({
    baja_voluntaria: !!cfg.baja_voluntaria,
    fecha_alta: cfg.fecha_alta ?? '',
    fecha_baja: cfg.fecha_baja ?? '',
    dias_it: cfg.dias_it ?? 0,
  });
  const [nz, setNz] = useState<any>({ kpi: 'K8_COCINA', motivo: 'ESCALADO_SIN_RESOLUCION', evidencia: '' });
  return (
    <>
      <section className="panel">
        <h2>Puertas de acceso</h2>
        <p className="small muted">Si alguna falla, el trimestre es cero con independencia de la nota y de las llaves.</p>
        <div className="form">
          <label>
            <span>
              <input
                type="checkbox"
                checked={!!f.seguridad_alimentaria}
                onChange={e => setF({ ...f, seguridad_alimentaria: e.target.checked ? 1 : 0 })}
              />{' '}
              Seguridad alimentaria: sin no conformidad crítica abierta y no escalada
            </span>
          </label>
          <label>
            Reporting: semanas con cierre e inventario en plazo (de 13; ≥11 supera)
            <input
              type="number"
              value={f.reporting_semanas_en_plazo}
              onChange={e => setF({ ...f, reporting_semanas_en_plazo: e.target.value })}
            />
          </label>
          <label>
            <span>
              <input type="checkbox" checked={!!f.control_caja} onChange={e => setF({ ...f, control_caja: e.target.checked ? 1 : 0 })} />{' '}
              Control de caja: sin descuadres no justificados
            </span>
          </label>
          <label>
            <span>
              <input type="checkbox" checked={!!f.integridad} onChange={e => setF({ ...f, integridad: e.target.checked ? 1 : 0 })} />{' '}
              Integridad: sin expediente firme por falta grave
            </span>
          </label>
          <label className="ancho">
            Notas
            <input value={f.notas} onChange={e => setF({ ...f, notas: e.target.value })} />
          </label>
          <div>
            <button
              className="btn"
              onClick={() =>
                enviar(
                  `config/${localId}/${periodoId}`,
                  { config: {}, puertas: { ...f, reporting_semanas_en_plazo: n(f.reporting_semanas_en_plazo) } },
                  'Puertas guardadas.',
                )
              }
            >
              Guardar puertas
            </button>
          </div>
        </div>
        <Msg />
      </section>
      <section className="panel">
        <h2>Situaciones especiales (carta §9)</h2>
        <p className="small muted">
          Baja voluntaria: pierde el complemento entero del trimestre. Incapacidad temporal de más de 15 días: prorrateo por tiempo
          efectivo. Alta o baja dentro del periodo: prorrateo por días. Cubrir otro local no cambia nada: los objetivos siguen siendo los de
          esta carta.
        </p>
        <div className="form">
          <label>
            <span>
              <input type="checkbox" checked={sit.baja_voluntaria} onChange={e => setSit({ ...sit, baja_voluntaria: e.target.checked })} />{' '}
              Baja voluntaria en el periodo (complemento 0)
            </span>
          </label>
          <label>
            Días de incapacidad temporal en el trimestre
            <input type="number" min={0} value={sit.dias_it} onChange={e => setSit({ ...sit, dias_it: e.target.value })} />
            <span className="small muted">Solo prorratea si son más de 15.</span>
          </label>
          <label>
            Fecha de alta en el puesto (si es dentro del trimestre)
            <input type="date" value={sit.fecha_alta} onChange={e => setSit({ ...sit, fecha_alta: e.target.value })} />
          </label>
          <label>
            Fecha de baja (si es dentro del trimestre)
            <input type="date" value={sit.fecha_baja} onChange={e => setSit({ ...sit, fecha_baja: e.target.value })} />
          </label>
          <div className="ancho">
            <button
              className="btn"
              onClick={() =>
                enviar(
                  `config/${localId}/${periodoId}`,
                  {
                    config: {
                      baja_voluntaria: sit.baja_voluntaria ? 1 : 0,
                      dias_it: Number(sit.dias_it) || 0,
                      fecha_alta: sit.fecha_alta || null,
                      fecha_baja: sit.fecha_baja || null,
                    },
                  },
                  'Situaciones guardadas. El prorrateo se ha recalculado.',
                )
              }
            >
              Guardar situaciones
            </button>{' '}
            <span className="small muted">Prorrateo actual: × {Number(cfg.prorrateo ?? 1).toFixed(3)}</span>
          </div>
        </div>
      </section>
      <AjusteMantenimiento localId={localId} periodoId={periodoId} actual={datos.ajusteMantenimiento} onCambio={onCambio} />
      <section className="panel">
        <h2>Neutralizaciones</h2>
        <p className="small muted">Solo por causa tasada. El KPI computa al 100%. Queda registrado quién la aprueba y con qué evidencia.</p>
        <div className="form">
          <label>
            KPI
            <select value={nz.kpi} onChange={e => setNz({ ...nz, kpi: e.target.value })}>
              {(modelo?.kpis ?? []).map((k: any) => (
                <option key={k.id} value={k.id}>
                  {k.nombre}
                </option>
              ))}
            </select>
          </label>
          <label>
            Motivo
            <select value={nz.motivo} onChange={e => setNz({ ...nz, motivo: e.target.value })}>
              {Object.entries(modelo?.motivos ?? {}).map(([k, t]) => (
                <option key={k} value={k}>
                  {t as string}
                </option>
              ))}
            </select>
          </label>
          <label className="ancho">
            Evidencia
            <input
              value={nz.evidencia}
              onChange={e => setNz({ ...nz, evidencia: e.target.value })}
              placeholder="registro, ticket, correo, fecha…"
            />
          </label>
          <div>
            <button className="btn" onClick={() => enviar(`neutralizacion/${localId}/${periodoId}`, nz, 'Neutralización registrada.')}>
              Registrar
            </button>
          </div>
        </div>
        {datos.neutralizaciones.length > 0 && (
          <table style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>KPI</th>
                <th>Motivo</th>
                <th>Evidencia</th>
                <th>Aprobada por</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {datos.neutralizaciones.map((x: any) => (
                <tr key={x.id}>
                  <td>{x.kpi}</td>
                  <td>{modelo?.motivos?.[x.motivo] ?? x.motivo}</td>
                  <td>{x.evidencia}</td>
                  <td>{x.aprobado_por}</td>
                  <td>
                    <button
                      className="btn sec peq"
                      onClick={() => enviar(`neutralizacion/${localId}/${periodoId}/${x.id}`, {}, 'Neutralización retirada.', 'DELETE')}
                    >
                      Retirar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Config({ localId, periodoId, datos, modelo, onCambio }: Props) {
  const { enviar, Msg } = useEnvio(onCambio);
  const cfg = datos.configuracion.config ?? {};
  const [c, setC] = useState<any>({
    importe_objetivo: cfg.importe_objetivo ?? 1500,
    perfil_canal: cfg.perfil_canal ?? 'MIXTO',
    suelo_nota_resenas: cfg.suelo_nota_resenas ?? 4,
    umbral_descuentos_pct: cfg.umbral_descuentos_pct ?? 0.3,
    productos_estrategicos: cfg.productos_estrategicos ?? '',
    fecha_comunicacion: cfg.fecha_comunicacion ?? '',
    fecha_extraccion_prevista: cfg.fecha_extraccion_prevista ?? '',
  });
  const kpis: any[] = modelo?.kpis ?? [];
  const [niv, setNiv] = useState<Record<string, any>>(
    Object.fromEntries(
      kpis.map(k => {
        const e = datos.configuracion.niveles.find((x: any) => x.kpi === k.id);
        return [k.id, { umbral: e?.umbral ?? '', llave: e?.llave ?? '', objetivo: e?.objetivo ?? '', excelencia: e?.excelencia ?? '' }];
      }),
    ),
  );
  const guardar = () =>
    enviar(
      `config/${localId}/${periodoId}`,
      {
        config: c,
        niveles: kpis
          .filter(k =>
            k.id === 'K9_DISPONIBILIDAD'
              ? niv[k.id].objetivo !== ''
              : niv[k.id].umbral !== '' && niv[k.id].objetivo !== '' && niv[k.id].excelencia !== '',
          )
          .map(k =>
            k.id === 'K9_DISPONIBILIDAD'
              ? { kpi: k.id, umbral: 0, objetivo: Number(niv[k.id].objetivo), excelencia: Number(niv[k.id].objetivo) }
              : {
                  kpi: k.id,
                  umbral: Number(niv[k.id].umbral),
                  llave: niv[k.id].llave === '' ? undefined : Number(niv[k.id].llave),
                  objetivo: Number(niv[k.id].objetivo),
                  excelencia: Number(niv[k.id].excelencia),
                },
          ),
      },
      'Configuración guardada.',
    );
  let bloqueAnterior = '';
  return (
    <section className="panel">
      <h2>Configuración del periodo — carta de objetivos</h2>
      <p className="small muted">
        Los pesos se fijan por fórmula (perfil de canal); los umbrales, por local, en las unidades de cada indicador. Todo esto se comunica
        por escrito a T−15. {cfg.autor && <span className="chip">{cfg.autor}</span>}
      </p>
      <div className="form">
        <label>
          Importe objetivo (€)
          <input type="number" value={c.importe_objetivo} onChange={e => setC({ ...c, importe_objetivo: Number(e.target.value) })} />
        </label>
        <label>
          Perfil de pesos
          <select value={c.perfil_canal} onChange={e => setC({ ...c, perfil_canal: e.target.value })}>
            <option>SALA</option>
            <option>MIXTO</option>
            <option>DELIVERY</option>
          </select>
        </label>
        <label>
          Suelo de nota de reseñas
          <input
            type="number"
            step="0.1"
            value={c.suelo_nota_resenas}
            onChange={e => setC({ ...c, suelo_nota_resenas: Number(e.target.value) })}
          />
          <span className="small muted">Bajo este valor el volumen de reseñas no computa (su peso pasa a la nota).</span>
        </label>
        <label>
          Umbral descuentos no tipificados (% ventas del mes)
          <input
            type="number"
            step="0.01"
            value={c.umbral_descuentos_pct}
            onChange={e => setC({ ...c, umbral_descuentos_pct: Number(e.target.value) })}
          />
        </label>
        <label>
          Producto o categoría estratégica
          <input
            value={c.productos_estrategicos}
            onChange={e => setC({ ...c, productos_estrategicos: e.target.value })}
            placeholder="p. ej. Entrantes y para compartir"
          />
        </label>
        <label>
          Fecha de comunicación
          <input type="date" value={c.fecha_comunicacion ?? ''} onChange={e => setC({ ...c, fecha_comunicacion: e.target.value })} />
        </label>
        <label>
          Fecha prevista de extracción
          <input
            type="date"
            value={c.fecha_extraccion_prevista ?? ''}
            onChange={e => setC({ ...c, fecha_extraccion_prevista: e.target.value })}
          />
        </label>
      </div>
      <h3 style={{ marginTop: 16 }}>Umbrales por KPI</h3>
      <p className="small muted">
        Cuatro puntos por indicador: Umbral (paga 50%), Llave (90%: lo que hay que sostener para no romper la llave del bloque), Objetivo
        (100%) y Excelencia (120%, tope). La Llave se calibra a mano; si se deja vacía se interpola entre Umbral y Objetivo. En los KPIs
        donde menos es mejor (precisión, incidencias) el Umbral es el valor más alto. Disponibilidad es binaria: solo tiene Objetivo.
      </p>
      <table>
        <thead>
          <tr>
            <th>KPI</th>
            <th className="n">Umbral (50%)</th>
            <th className="n">Llave (90%)</th>
            <th className="n">Objetivo (100%)</th>
            <th className="n">Excelencia (120%)</th>
          </tr>
        </thead>
        <tbody>
          {kpis.map(k => {
            const cab =
              k.bloque !== bloqueAnterior ? (
                <tr key={'b' + k.bloque}>
                  <td colSpan={5} className="small muted" style={{ paddingTop: 12 }}>
                    <strong>
                      {
                        {
                          VENTAS: 'Ventas',
                          ATENCION: 'Atención al cliente',
                          OPERACIONES: 'Operaciones de canal',
                          MANTENIMIENTO: 'Mantenimiento',
                          DIRECCION: 'Dirección',
                        }[k.bloque as string]
                      }
                    </strong>
                  </td>
                </tr>
              ) : null;
            bloqueAnterior = k.bloque;
            const binario = k.id === 'K9_DISPONIBILIDAD';
            return [
              cab,
              <tr key={k.id}>
                <td>
                  {k.nombre}{' '}
                  <span className="small muted">
                    · {k.peso}% · {k.unidad}
                  </span>
                </td>
                {(['umbral', 'llave', 'objetivo', 'excelencia'] as const).map(col => (
                  <td className="n" key={col}>
                    {binario && col !== 'objetivo' ? (
                      <span className="muted">—</span>
                    ) : (
                      <input
                        type="number"
                        step="any"
                        style={{ width: 96 }}
                        value={niv[k.id][col]}
                        onChange={e => setNiv({ ...niv, [k.id]: { ...niv[k.id], [col]: e.target.value } })}
                      />
                    )}
                  </td>
                ))}
              </tr>,
            ];
          })}
        </tbody>
      </table>
      <div style={{ marginTop: 12 }}>
        <button className="btn" onClick={guardar}>
          Guardar configuración
        </button>
      </div>
      <Msg />
      <h3 style={{ marginTop: 24 }}>Vaciar datos del periodo</h3>
      <p className="small muted">
        Borra meses, Uber, checklists, visitas, fichas, compromisos, valoración, neutralizaciones y cierre de este local en este periodo.
        Conserva la configuración y los umbrales. Sirve para quitar los datos de ejemplo del sembrado antes de empezar de verdad.
      </p>
      <button
        className="btn sec"
        onClick={() => {
          const t = prompt(`Escribe ${localId} para confirmar el borrado de los datos de ${periodoId}`);
          if (t === localId) enviar(`vaciar/${localId}/${periodoId}`, { confirmar: t }, 'Datos vaciados.');
        }}
      >
        Vaciar datos operativos…
      </button>
    </section>
  );
}

// ---------- Historial de cambios y copia de seguridad ----------
const ENTIDADES: Record<string, string> = {
  mes: 'Ventas y reseñas',
  uber: 'Uber Eats',
  checklist: 'Checklist del Manager',
  'checklist-direccion': 'Checklist de Dirección',
  visita: 'Visita',
  hallazgo: 'Hallazgo',
  ficha: 'Cliente misterioso',
  compromiso: 'Compromiso',
  ajuste: 'Ajuste de Mantenimiento',
  cualitativa: 'Valoración cualitativa',
  descuentos: 'Descuentos',
  'coste-personal': 'Coste de personal',
  neutralizacion: 'Neutralización',
  cierre: 'Cierre del trimestre',
  vaciado: 'Vaciado de datos',
  configuracion: 'Configuración',
  niveles: 'Umbrales',
  puertas: 'Puertas',
};
const corto = (v: any) => {
  const t = v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return t.length > 70 ? t.slice(0, 67) + '…' : t;
};
const OCULTOS = new Set(['ts', 'autor', 'local_id', 'periodo_id', 'id', 'semana_id']);

/** Qué cambió entre dos versiones de un dato, campo a campo. */
function cambios(antesTxt: string | null, despuesTxt: string | null): string[] {
  const antes = antesTxt ? JSON.parse(antesTxt) : null;
  const despues = despuesTxt ? JSON.parse(despuesTxt) : null;
  if (!antes && !despues) return [];
  if (!antes) return ['alta'];
  if (!despues) return ['borrado'];
  if (Array.isArray(antes.lineas) && Array.isArray(despues.lineas)) {
    const clave = (l: any) => `${l.estado}|${l.aviso_en_24h}|${l.observacion ?? ''}`;
    const prev = new Map(antes.lineas.map((l: any) => [l.linea_id, l]));
    const dif = despues.lineas
      .filter((l: any) => {
        const a: any = prev.get(l.linea_id);
        return !a || clave(a) !== clave(l);
      })
      .map((l: any) => {
        const a: any = prev.get(l.linea_id);
        return `${l.linea_id}: ${a ? `${a.estado}${a.aviso_en_24h ? ' con aviso' : ''}` : '—'} → ${l.estado}${l.aviso_en_24h ? ' con aviso' : ''}`;
      });
    const firmas = ['firma_manager', 'firma_jefe_cocina']
      .filter(k => antes[k] !== despues[k])
      .map(k => `${k}: ${corto(antes[k])} → ${corto(despues[k])}`);
    return [...firmas, ...dif];
  }
  const claves = [...new Set([...Object.keys(antes), ...Object.keys(despues)])].filter(k => !OCULTOS.has(k));
  return claves
    .filter(k => JSON.stringify(antes[k]) !== JSON.stringify(despues[k]))
    .map(k => `${k}: ${corto(antes[k])} → ${corto(despues[k])}`);
}

async function descargarCopia(): Promise<void> {
  const r = await fetch('/api/copia', { headers: { 'X-Token': getToken() } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText);
  const nombre = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? 'incentivos.db';
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const MOTIVO_COPIA: Record<string, string> = { diaria: 'Diaria', cierre: 'Cierre', manual: 'Manual' };

/** Estado de las copias automáticas a Google Drive, con botón para hacer una ahora. */
function CopiasDrive() {
  const [estado, setEstado] = useState<any>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const cargar = () =>
    api('copia-drive')
      .then(setEstado)
      .catch(e => setMsg({ tipo: 'error', texto: e.message }));
  useEffect(() => {
    cargar();
  }, []);
  async function copiarAhora() {
    setOcupado(true);
    setMsg(null);
    try {
      const r = await post('copia-drive', {});
      setMsg({ tipo: 'ok', texto: `Copia guardada en Drive: ${r.nombre}` });
    } catch (e: any) {
      setMsg({ tipo: 'error', texto: e.message });
    } finally {
      setOcupado(false);
      cargar();
    }
  }
  if (!estado) return msg ? <div className={msg.tipo}>{msg.texto}</div> : null;
  return (
    <>
      <h3>Copias automáticas en Google Drive</h3>
      {estado.error ? (
        <div className="error">La configuración de Drive tiene un problema: {estado.error}</div>
      ) : estado.configurado ? (
        <p className="small muted">
          Activas. Cada día a partir de las 3:00 se guarda una copia en la carpeta de Drive (se conservan las últimas {estado.conservadas}),
          y otra cada vez que se cierra un trimestre, que no se borra nunca. La carpeta está compartida con la cuenta{' '}
          <code>{estado.cuenta}</code>.
        </p>
      ) : (
        <p className="small muted">
          Sin configurar: de momento las copias solo se pueden descargar a mano. Para activarlas hay que crear una cuenta de servicio de
          Google y poner sus datos en Railway (los pasos están en el README).
        </p>
      )}
      {estado.configurado && (
        <button className="btn sec" disabled={ocupado} onClick={copiarAhora}>
          {ocupado ? 'Copiando…' : 'Copiar a Drive ahora'}
        </button>
      )}
      {msg && (
        <div className={msg.tipo} style={{ marginTop: 10 }}>
          {msg.texto}
        </div>
      )}
      {estado.ultimas.length > 0 && (
        <table style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Cuándo</th>
              <th>Tipo</th>
              <th>Resultado</th>
              <th>Fichero</th>
            </tr>
          </thead>
          <tbody>
            {estado.ultimas.map((c: any) => (
              <tr key={c.id}>
                <td className="small">{new Date(c.ts).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td className="small">{MOTIVO_COPIA[c.motivo] ?? c.motivo}</td>
                <td className="small">
                  <span className={c.ok ? 'estado verde' : 'estado rojo'}>{c.ok ? 'Guardada' : 'Fallida'}</span> {c.detalle}
                </td>
                <td className="small">{c.nombre}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Historial({ datos }: Props) {
  const [filtro, setFiltro] = useState('');
  const [msg, setMsg] = useState('');
  const filas: any[] = (datos.historial ?? []).filter((h: any) => !filtro || h.entidad === filtro);
  const presentes: string[] = [...new Set<string>((datos.historial ?? []).map((h: any) => String(h.entidad)))];
  return (
    <>
      <section className="panel">
        <h2>Copia de seguridad</h2>
        <p className="small muted">
          La copia contiene la base de datos completa (todos los locales y periodos, con su historial y los usuarios) en un único fichero.
          Guárdala solo en sitios privados.
        </p>
        <CopiasDrive />
        <h3 style={{ marginTop: 22 }}>Descarga manual</h3>
        <button
          className="btn sec"
          onClick={() => {
            setMsg('');
            descargarCopia()
              .then(() => setMsg('Copia descargada.'))
              .catch(e => setMsg(e.message));
          }}
        >
          Descargar copia de la base de datos
        </button>
        {msg && (
          <span className="small" style={{ marginLeft: 10 }}>
            {msg}
          </span>
        )}
      </section>
      <section className="panel">
        <h2>Historial de cambios</h2>
        <p className="small muted">
          Cada alta, cambio o borrado de un dato de este local y periodo, con quién lo hizo y cuándo. Sirve para responder a una
          reclamación. Se muestran los 300 más recientes; la copia de seguridad los contiene todos.
        </p>
        <div className="form" style={{ marginBottom: 12 }}>
          <label>
            Mostrar
            <select value={filtro} onChange={e => setFiltro(e.target.value)}>
              <option value="">Todo</option>
              {presentes.map(e => (
                <option key={e} value={e}>
                  {ENTIDADES[e] ?? e}
                </option>
              ))}
            </select>
          </label>
        </div>
        {filas.length === 0 ? (
          <p className="muted">Sin cambios registrados.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Cuándo</th>
                <th>Quién</th>
                <th>Qué</th>
                <th>Cambio</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(h => (
                <tr key={h.id}>
                  <td className="small">{String(h.ts).slice(0, 16).replace('T', ' ')}</td>
                  <td className="small">{h.autor}</td>
                  <td className="small">
                    {ENTIDADES[h.entidad] ?? h.entidad} · {h.clave}
                  </td>
                  <td className="small">
                    {cambios(h.antes, h.despues).map((c, i) => (
                      <div key={i}>{c}</div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
