import { useCallback, useEffect, useState } from 'react';
import { api, eur, getToken, nombreMes, num, post, setToken } from './api';
import { Detalle } from './Detalle';
import { Checklist } from './Checklist';
import { Entrada } from './Entrada';
import { compartirDrive, descargarPdf, docLiquidacion } from './pdf';

type Yo = { rol: 'DIRECCION' | 'MANAGER'; local_id: string | null; nombre: string; email: string; debe_cambiar?: boolean };

export function App() {
  const [yo, setYo] = useState<Yo | null>(null);
  const [cargando, setCargando] = useState(!!getToken());
  useEffect(() => {
    if (getToken())
      api<Yo>('yo')
        .then(setYo)
        .catch(() => setToken(''))
        .finally(() => setCargando(false));
  }, []);
  if (cargando) return null;
  if (!yo) return <Login onOk={setYo} />;
  return (
    <Shell
      yo={yo}
      salir={() => {
        setToken('');
        setYo(null);
      }}
    />
  );
}

function Login({ onOk }: { onOk: (y: Yo) => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [cargando, setCargando] = useState(false);
  const entrar = async () => {
    setErr('');
    setCargando(true);
    try {
      setToken('');
      const r = await post<{ token: string; usuario: Yo }>('login', { email, password: pw });
      setToken(r.token);
      onOk(r.usuario);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setCargando(false);
    }
  };
  return (
    <div className="login">
      <h1>
        Juancho's <b>BBQ</b>
      </h1>
      <p className="muted">Complemento de puesto de Manager · seguimiento</p>
      <input
        type="email"
        placeholder="Correo"
        autoComplete="username"
        value={email}
        onChange={e => setEmail(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && entrar()}
        autoFocus
      />
      <input
        type="password"
        placeholder="Contraseña"
        autoComplete="current-password"
        value={pw}
        onChange={e => setPw(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && entrar()}
      />
      {err && <div className="error">{err}</div>}
      <button className="btn" onClick={entrar} disabled={cargando || !email || !pw}>
        Entrar
      </button>
      <p className="small muted" style={{ marginTop: 14 }}>
        Si no tienes acceso o has olvidado la contraseña, pídeselo a Dirección.
      </p>
    </div>
  );
}

function CambiarPassword({ yo, obligatorio, onHecho }: { yo: Yo; obligatorio: boolean; onHecho: () => void }) {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [rep, setRep] = useState('');
  const [msg, setMsg] = useState('');
  const guardar = async () => {
    setMsg('');
    if (nueva !== rep) {
      setMsg('Las dos contraseñas nuevas no coinciden');
      return;
    }
    try {
      await post('mi-password', { actual, nueva });
      onHecho();
    } catch (e: any) {
      setMsg(e.message);
    }
  };
  return (
    <div className="login">
      <h2>{obligatorio ? 'Elige tu contraseña' : 'Cambiar contraseña'}</h2>
      <p className="small muted">
        {obligatorio
          ? 'Es tu primera entrada o Dirección te ha restablecido la contraseña: elige una tuya para seguir.'
          : 'Mínimo 10 caracteres, con letras y números.'}{' '}
        Sesión de {yo.email}.
      </p>
      <input
        type="password"
        placeholder="Contraseña actual"
        autoComplete="current-password"
        value={actual}
        onChange={e => setActual(e.target.value)}
      />
      <input
        type="password"
        placeholder="Nueva contraseña (10+ caracteres, letras y números)"
        autoComplete="new-password"
        value={nueva}
        onChange={e => setNueva(e.target.value)}
      />
      <input
        type="password"
        placeholder="Repite la nueva"
        autoComplete="new-password"
        value={rep}
        onChange={e => setRep(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && guardar()}
      />
      {msg && <div className="error">{msg}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={guardar} disabled={!actual || !nueva || !rep}>
          Guardar
        </button>
        {!obligatorio && (
          <button className="btn sec" onClick={onHecho}>
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}

function Usuarios({ locales, yo }: { locales: any[]; yo: Yo }) {
  const [lista, setLista] = useState<any[]>([]);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const vacio = { email: '', nombre: '', rol: 'MANAGER', local_id: locales[0]?.id ?? '', password: '' };
  const [f, setF] = useState<any>(vacio);
  const cargar = () =>
    api('usuarios')
      .then(setLista)
      .catch(e => setMsg({ tipo: 'error', texto: e.message }));
  useEffect(() => {
    cargar();
  }, []);
  const hacer = async (fn: () => Promise<any>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ tipo: 'ok', texto: ok });
      cargar();
    } catch (e: any) {
      setMsg({ tipo: 'error', texto: e.message });
    }
  };
  const nombreLocal = (id: string | null) => locales.find(l => l.id === id)?.nombre ?? id ?? '—';
  return (
    <>
      <section className="panel">
        <h2>Nuevo usuario</h2>
        <p className="small muted">
          El usuario entra con su correo y esta contraseña, y la app le pedirá cambiarla la primera vez. Dirección ve todo; un Manager solo
          ve su local.
        </p>
        <div className="form">
          <label>
            Correo
            <input
              type="email"
              value={f.email}
              onChange={e => setF({ ...f, email: e.target.value })}
              placeholder="nombre@equipojuanchos.com"
            />
          </label>
          <label>
            Nombre
            <input value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} />
          </label>
          <label>
            Rol
            <select value={f.rol} onChange={e => setF({ ...f, rol: e.target.value })}>
              <option value="MANAGER">Manager</option>
              <option value="DIRECCION">Dirección</option>
            </select>
          </label>
          {f.rol === 'MANAGER' && (
            <label>
              Local
              <select value={f.local_id} onChange={e => setF({ ...f, local_id: e.target.value })}>
                {locales.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Contraseña inicial
            <input
              type="text"
              autoComplete="off"
              value={f.password}
              onChange={e => setF({ ...f, password: e.target.value })}
              placeholder="10+ caracteres, letras y números"
            />
          </label>
          <div>
            <button
              className="btn"
              disabled={!f.email || !f.nombre || !f.password}
              onClick={() =>
                hacer(
                  () => post('usuarios', { ...f, debe_cambiar: true }),
                  `Usuario ${f.email} creado. Pásale la contraseña inicial por un canal seguro.`,
                ).then(() => setF(vacio))
              }
            >
              Crear
            </button>
          </div>
        </div>
        {msg && <div className={msg.tipo}>{msg.texto}</div>}
      </section>
      <section className="panel">
        <h2>Usuarios con acceso</h2>
        <table>
          <thead>
            <tr>
              <th>Correo</th>
              <th>Nombre</th>
              <th>Rol</th>
              <th>Local</th>
              <th>Estado</th>
              <th>Último acceso</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lista.map(u => (
              <tr key={u.email} style={u.activo ? undefined : { opacity: 0.55 }}>
                <td>
                  {u.email}
                  {u.email === yo.email && <span className="chip"> tú</span>}
                </td>
                <td>{u.nombre}</td>
                <td>{u.rol === 'DIRECCION' ? 'Dirección' : 'Manager'}</td>
                <td>{u.rol === 'MANAGER' ? nombreLocal(u.local_id) : '—'}</td>
                <td>
                  {u.activo ? (
                    u.debe_cambiar ? (
                      <span className="estado ambar">debe cambiar contraseña</span>
                    ) : (
                      <span className="estado verde">activo</span>
                    )
                  ) : (
                    <span className="estado rojo">sin acceso</span>
                  )}
                </td>
                <td className="small">
                  {u.ultimo_acceso ? String(u.ultimo_acceso).slice(0, 16).replace('T', ' ') : <span className="muted">nunca</span>}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button
                    className="btn sec peq"
                    onClick={() => {
                      const nombre = prompt('Nombre', u.nombre);
                      if (nombre === null) return;
                      const rol = prompt('Rol: MANAGER o DIRECCION', u.rol);
                      if (rol === null) return;
                      let local_id = u.local_id;
                      if (rol === 'MANAGER') {
                        local_id = prompt(`Local (${locales.map(l => l.id).join(', ')})`, u.local_id ?? locales[0]?.id) ?? u.local_id;
                      }
                      hacer(() => post(`usuarios/${encodeURIComponent(u.email)}`, { nombre, rol, local_id }), 'Usuario actualizado.');
                    }}
                  >
                    Editar
                  </button>{' '}
                  <button
                    className="btn sec peq"
                    onClick={() => {
                      const p = prompt(
                        `Nueva contraseña para ${u.email} (10+ caracteres, letras y números). Se le pedirá cambiarla al entrar.`,
                      );
                      if (p)
                        hacer(
                          () => post(`usuarios/${encodeURIComponent(u.email)}/password`, { password: p }),
                          'Contraseña restablecida; sus sesiones abiertas se han cerrado.',
                        );
                    }}
                  >
                    Restablecer
                  </button>{' '}
                  {u.activo ? (
                    <button
                      className="btn sec peq"
                      onClick={() => {
                        if (confirm(`¿Quitar el acceso a ${u.email}? Podrás reactivarlo después.`))
                          hacer(() => post(`usuarios/${encodeURIComponent(u.email)}`, { activo: false }), 'Acceso retirado.');
                      }}
                    >
                      Quitar acceso
                    </button>
                  ) : (
                    <button
                      className="btn sec peq"
                      onClick={() => hacer(() => post(`usuarios/${encodeURIComponent(u.email)}`, { activo: true }), 'Acceso reactivado.')}
                    >
                      Reactivar
                    </button>
                  )}{' '}
                  <button
                    className="btn sec peq"
                    onClick={() => {
                      if (confirm(`¿Borrar definitivamente a ${u.email}?`))
                        hacer(() => api(`usuarios/${encodeURIComponent(u.email)}`, { method: 'DELETE', body: {} }), 'Usuario borrado.');
                    }}
                  >
                    Borrar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function Shell({ yo: yoInicial, salir }: { yo: Yo; salir: () => void }) {
  const [yo, setYo] = useState<Yo>(yoInicial);
  const [vistaGlobal, setVistaGlobal] = useState<'' | 'usuarios' | 'password'>(yoInicial.debe_cambiar ? 'password' : '');
  const [periodos, setPeriodos] = useState<any[]>([]);
  const [periodoId, setPeriodoId] = useState('');
  const [locales, setLocales] = useState<any[]>([]);
  const [localId, setLocalId] = useState(yo.local_id ?? '');
  const [hasta, setHasta] = useState<string>('');
  const [modelo, setModelo] = useState<any>(null);
  const [catalogo, setCatalogo] = useState<any[]>([]);
  const recargarPeriodos = () => api('periodos').then(setPeriodos);
  useEffect(() => {
    Promise.all([api('periodos'), api('locales'), api('modelo'), api('catalogo')]).then(([p, l, m, c]) => {
      setPeriodos(p);
      setLocales(l);
      setModelo(m);
      setCatalogo(c);
      const per = p[0];
      setPeriodoId(per?.id ?? '');
      // Por defecto, el mes en curso aislado; fuera del trimestre, el trimestre entero.
      const hoy = new Date().toISOString().slice(0, 7);
      const i = (per?.meses ?? []).indexOf(hoy);
      setHasta(i >= 0 ? `M${i + 1}` : 'T');
    });
  }, []);
  const periodo = periodos.find(p => p.id === periodoId);
  return (
    <>
      <header className="cabecera">
        <span className="marca">
          Juancho's <b>BBQ</b> · Complemento de Manager
        </span>
        <span className="sep" />
        {periodos.length > 1 && (
          <select value={periodoId} onChange={e => setPeriodoId(e.target.value)}>
            {periodos.map(p => (
              <option key={p.id} value={p.id}>
                {p.nombre}
                {p.pagos_cerrados ? ' · cerrado' : ''}
              </option>
            ))}
          </select>
        )}
        {periodo && (
          <select value={hasta} onChange={e => setHasta(e.target.value)} aria-label="Vista">
            {cortes(periodo).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        )}
        <span title={yo.email}>{yo.nombre}</span>
        {yo.rol === 'DIRECCION' && (
          <button
            onClick={() => {
              setLocalId('');
              setVistaGlobal(vistaGlobal === 'usuarios' ? '' : 'usuarios');
            }}
          >
            {vistaGlobal === 'usuarios' ? 'Locales' : 'Usuarios'}
          </button>
        )}
        <button onClick={() => setVistaGlobal('password')}>Contraseña</button>
        <button
          onClick={async () => {
            try {
              await post('logout', {});
            } catch {
              /* da igual */
            }
            salir();
          }}
        >
          Salir
        </button>
      </header>
      <main className="contenido">
        {vistaGlobal === 'password' && (
          <CambiarPassword
            yo={yo}
            obligatorio={!!yo.debe_cambiar}
            onHecho={() => {
              setYo({ ...yo, debe_cambiar: false });
              setVistaGlobal('');
            }}
          />
        )}
        {vistaGlobal === 'usuarios' && yo.rol === 'DIRECCION' && <Usuarios locales={locales} yo={yo} />}
        {vistaGlobal === '' && periodo && yo.rol === 'DIRECCION' && !localId && (
          <>
            <Resumen
              periodoId={periodoId}
              hasta={hasta}
              cerrado={!!periodo.pagos_cerrados && (hasta || 'T') === 'T'}
              onLocal={setLocalId}
            />
            {!periodo.pagos_cerrados && <EstadoCarga periodoId={periodoId} onLocal={setLocalId} />}
            <Pagos key={periodoId} periodo={periodo} onCerrado={recargarPeriodos} />
          </>
        )}
        {vistaGlobal === '' && periodo && localId && (
          <Local
            yo={yo}
            localId={localId}
            periodo={periodo}
            hasta={hasta}
            modelo={modelo}
            catalogo={catalogo}
            locales={locales}
            volver={yo.rol === 'DIRECCION' ? () => setLocalId('') : undefined}
          />
        )}
      </main>
    </>
  );
}

/** Botón de no retorno: mientras no se pulsa, todo se puede corregir; después, el trimestre queda guardado tal cual. */
function Pagos({ periodo, onCerrado }: { periodo: any; onCerrado: () => void }) {
  const [e, setE] = useState<any>(null);
  const [texto, setTexto] = useState('');
  const [msg, setMsg] = useState('');
  const [enviando, setEnviando] = useState(false);
  const cargar = useCallback(() => {
    api(`pagos/${periodo.id}`)
      .then(setE)
      .catch(x => setMsg(x.message));
  }, [periodo.id]);
  useEffect(cargar, [cargar]);
  if (!e) return msg ? <div className="error">{msg}</div> : null;
  const total = e.locales.reduce((s: number, l: any) => s + (l.pago ?? 0), 0);
  const frase = `CERRAR ${periodo.nombre}`;
  return (
    <section className="panel">
      <h2>Pagos {periodo.nombre}</h2>
      {e.cerrado ? (
        <div className="ok">
          Pagos cerrados el {e.cerrado.ts.slice(0, 10)} por {e.cerrado.cerrado_por}. Este trimestre solo se puede consultar.
        </div>
      ) : (
        <p className="small muted">
          Hasta que se cierren los pagos se puede corregir cualquier dato y repetir la liquidación de cada local. Ciérralos cuando ya se
          haya pagado y no queden reclamaciones: a partir de ahí el trimestre queda guardado tal cual y nadie, tampoco Dirección, puede
          cambiarlo.
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th>Local</th>
            <th className="n">Liquidado</th>
            {!e.cerrado && <th>Estado</th>}
          </tr>
        </thead>
        <tbody>
          {e.locales.map((l: any) => (
            <tr key={l.id}>
              <td>{l.nombre}</td>
              <td className="n">{l.pago === null ? '—' : eur(l.pago)}</td>
              {!e.cerrado && (
                <td>{l.problema ? <span className="estado ambar">{l.problema}</span> : <span className="estado verde">listo</span>}</td>
              )}
            </tr>
          ))}
          <tr>
            <td>
              <strong>Total</strong>
            </td>
            <td className="n">
              <strong>{eur(total)}</strong>
            </td>
            {!e.cerrado && <td></td>}
          </tr>
        </tbody>
      </table>
      {!e.cerrado && !e.terminado && <p className="small muted">El trimestre termina el {e.fin}. El cierre de pagos se activa después.</p>}
      {!e.cerrado && e.terminado && !e.listo && (
        <p className="small muted">Para poder cerrar, liquida cada local en su pestaña «Cierre del trimestre».</p>
      )}
      {e.listo && (
        <div className="form" style={{ marginTop: 14 }}>
          <label>
            Para confirmar, escribe «{frase}»
            <input value={texto} onChange={x => setTexto(x.target.value)} />
          </label>
          <div>
            <button
              className="btn"
              disabled={texto.trim() !== frase || enviando}
              onClick={async () => {
                setEnviando(true);
                setMsg('');
                try {
                  await post(`pagos/${periodo.id}/cerrar`, { confirmar: texto.trim() });
                  cargar();
                  onCerrado();
                } catch (x: any) {
                  setMsg(x.message);
                } finally {
                  setEnviando(false);
                }
              }}
            >
              Pagos {periodo.nombre} cerrados
            </button>
          </div>
        </div>
      )}
      {msg && <div className="error">{msg}</div>}
    </section>
  );
}

/** Resultado del local trimestre a trimestre. */
function Evolucion({ localId }: { localId: string }) {
  const [filas, setFilas] = useState<any[] | null>(null);
  useEffect(() => {
    api(`evolucion/${localId}`)
      .then(setFilas)
      .catch(() => setFilas([]));
  }, [localId]);
  if (!filas) return <p className="muted">Cargando…</p>;
  const B: [string, string][] = [
    ['VENTAS', 'Ventas'],
    ['ATENCION', 'Atención'],
    ['OPERACIONES', 'Operaciones'],
    ['MANTENIMIENTO', 'Mantenim.'],
    ['DIRECCION', 'Dirección'],
  ];
  return (
    <section className="panel">
      <h2>Trimestre a trimestre</h2>
      <p className="small muted">
        Las reglas y los objetivos pueden cambiar de un trimestre a otro: una nota más baja no siempre significa un trimestre peor. Para ver
        el detalle de uno anterior, elígelo arriba.
      </p>
      <table>
        <thead>
          <tr>
            <th>Trimestre</th>
            {B.map(([k, t]) => (
              <th className="n" key={k}>
                {t}
              </th>
            ))}
            <th className="n">Llaves</th>
            <th className="n">Nota</th>
            <th className="n">Complemento</th>
          </tr>
        </thead>
        <tbody>
          {filas.map(f => (
            <tr key={f.periodo_id}>
              <td>
                <strong>{f.nombre}</strong>
                <div className="small muted">{f.cerrado ? 'pagos cerrados' : 'abierto, puede cambiar'}</div>
              </td>
              {B.map(([k]) => (
                <td className="n" key={k}>
                  {f.bloques[k] === undefined ? '—' : `${num(f.bloques[k])} %`}
                </td>
              ))}
              <td className="n">{f.llaves} de 4</td>
              <td className="n">{num(f.logro)} %</td>
              <td className="n">
                <strong>{eur(f.pago)}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const COLOR_SEMAFORO: Record<string, string> = { verde: 'var(--verde)', ambar: 'var(--ambar)', rojo: 'var(--rojo)' };

/** Símbolo de cada bloque troncal: euro (ventas), estrella (reseñas y trato), bolsa de pedido (canal), llave inglesa (mantenimiento). */
function Simbolo({ bloque }: { bloque: string }) {
  const c = { fill: 'none', stroke: '#fff', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (bloque) {
    case 'VENTAS':
      return (
        <text x="12" y="17.5" textAnchor="middle" fontSize="15" fontWeight="700" fill="#fff" fontFamily="Roboto, sans-serif">
          €
        </text>
      );
    case 'ATENCION':
      return (
        <path d="M12 5.8l1.95 3.95 4.35.63-3.15 3.07.74 4.33L12 15.72 8.11 17.78l.74-4.33L5.7 10.38l4.35-.63z" fill="#fff" stroke="none" />
      );
    case 'OPERACIONES': // bolsa de pedido: el punto de control del Manager es la bolsa antes de grapar
      return (
        <g {...c}>
          <path d="M6.8 9.2h10.4l-.9 9.3H7.7z" />
          <path d="M9.6 9.2a2.4 2.4 0 014.8 0" />
        </g>
      );
    case 'MANTENIMIENTO': // llave inglesa
      return (
        <g {...c}>
          <path d="M16.4 7.1a3.4 3.4 0 00-4.5 4.3l-4.9 4.9 1.7 1.7 4.9-4.9a3.4 3.4 0 004.3-4.5l-2 2-1.5-1.5z" />
        </g>
      );
    default:
      return null;
  }
}

function IconoBloque({
  bloque,
  nombre,
  logro,
  semaforo,
  esLlave,
}: {
  bloque: string;
  nombre: string;
  logro: number;
  semaforo: string | null;
  esLlave: boolean;
}) {
  const color = esLlave ? (COLOR_SEMAFORO[semaforo ?? 'rojo'] ?? 'var(--rojo)') : 'var(--azul)';
  return (
    <svg className="icono-bloque" viewBox="0 0 24 24" width="30" height="30" role="img" aria-label={`${nombre}: ${num(logro)} %`}>
      <title>{`${nombre}: ${num(logro)} %`}</title>
      <rect x="0" y="0" width="24" height="24" rx="4" fill={color} />
      {esLlave ? (
        <Simbolo bloque={bloque} />
      ) : (
        <text x="12" y="16.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff" fontFamily="Roboto, sans-serif">
          {Math.round(logro)}
        </text>
      )}
    </svg>
  );
}

/** Vistas: cada mes aislado, los dos primeros acumulados y el trimestre. */
export function cortes(periodo: any): [string, string][] {
  const m: string[] = periodo?.meses ?? [];
  const n = (i: number) => (m[i] ? ` (${nombreMes(m[i])})` : '');
  return [
    ['M1', `Mes 1${n(0)}`],
    ['M2', `Mes 2${n(1)}`],
    ['M3', `Mes 3${n(2)}`],
    ['M1+M2', 'M1 + M2'],
    ['T', 'Trimestre'],
  ];
}
const textoCorte = (periodo: any, c: string) => cortes(periodo).find(([v]) => v === c)?.[1] ?? 'Trimestre';

function Resumen({
  periodoId,
  hasta,
  cerrado,
  onLocal,
}: {
  periodoId: string;
  hasta: string;
  cerrado: boolean;
  onLocal: (id: string) => void;
}) {
  const [filas, setFilas] = useState<any[] | null>(null);
  useEffect(() => {
    setFilas(null);
    api(`resumen/${periodoId}?corte=${encodeURIComponent(hasta || 'T')}`).then(setFilas);
  }, [periodoId, hasta]);
  if (!filas) return <p className="muted">Calculando…</p>;
  const total = filas.filter(f => f.ok).reduce((s, f) => s + f.pago, 0);
  return (
    <>
      <h1>
        Los locales del modelo ·{' '}
        {({ M1: 'mes 1', M2: 'mes 2', M3: 'mes 3', 'M1+M2': 'meses 1 y 2', T: 'trimestre' } as Record<string, string>)[hasta || 'T']}
      </h1>
      <p className="muted">
        Un icono por bloque: euro (ventas), estrella (atención), bolsa (operaciones) y llave inglesa (mantenimiento) son las cuatro llaves —
        rojo es una llave rota hoy, ámbar cumple sin margen. El quinto, en azul, es Dirección con su nota: puntúa, pero no es llave. Pulsa
        un local para ver el desglose y cargar datos.
      </p>
      <section className="panel">
        <table className="resumen-locales">
          <thead>
            <tr>
              <th>Local</th>
              <th>Manager</th>
              <th>Llaves</th>
              <th className="n">Ventas</th>
              <th className="n">Atención</th>
              <th className="n">Operaciones</th>
              <th className="n">Mantenim.</th>
              <th className="n">Dirección</th>
              <th className="n">Nota</th>
              <th className="n">Complemento</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(f => (
              <tr
                key={f.local.id}
                className="fila-local"
                onClick={() => onLocal(f.local.id)}
                tabIndex={0}
                onKeyDown={e => e.key === 'Enter' && onLocal(f.local.id)}
              >
                <td>
                  <strong>{f.local.nombre}</strong>
                  {!f.local.en_piloto && <span className="chip"> se mide, no se paga</span>}
                </td>
                <td>{f.manager ?? <span className="muted">—</span>}</td>
                {f.ok ? (
                  <>
                    <td>
                      <span className="llaves">
                        {f.bloques.map((b: any) => (
                          <IconoBloque
                            key={b.bloque}
                            bloque={b.bloque}
                            nombre={b.nombre}
                            logro={b.logro}
                            semaforo={b.llaveCumplida ? b.semaforo : 'rojo'}
                            esLlave={b.esLlave}
                          />
                        ))}
                      </span>
                    </td>
                    {f.bloques.map((b: any) => (
                      <td className="n" key={b.bloque}>
                        {num(b.logro)} %
                      </td>
                    ))}
                    <td className="n">
                      <strong>{num(f.logro)} %</strong>
                    </td>
                    <td className="n">
                      <strong>{eur(f.pago)}</strong>
                      {!f.puertas && <div className="estado rojo small">puerta no superada</div>}
                      {f.llaves < 4 && f.puertas && <div className="estado ambar small">{f.llaves} de 4 llaves</div>}
                    </td>
                  </>
                ) : (
                  <td colSpan={8} className="muted">
                    {f.error}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={9} className="muted">
                {cerrado ? 'Total pagado' : 'Total estimado'}
              </td>
              <td className="n">
                <strong>{eur(total)}</strong>
              </td>
            </tr>
          </tfoot>
        </table>
      </section>
    </>
  );
}

function EstadoCarga({ periodoId, onLocal }: { periodoId: string; onLocal: (id: string) => void }) {
  const [filas, setFilas] = useState<any[] | null>(null);
  useEffect(() => {
    api(`estado/${periodoId}`)
      .then(setFilas)
      .catch(() => setFilas([]));
  }, [periodoId]);
  if (!filas || filas.length === 0) return null;
  const pendiente = filas.some(f => f.meses.some((m: any) => m.vencido && m.falta.length));
  return (
    <section className="panel">
      <h2>Qué falta por cargar</h2>
      <p className="small muted">Meses ya vencidos con datos sin cargar. Lo que aparezca aquí en enero es lo que retrasa la liquidación.</p>
      <table>
        <thead>
          <tr>
            <th>Local</th>
            <th>Meses</th>
            <th className="n">Checklists</th>
            <th className="n">Visitas</th>
            <th className="n">Fichas</th>
            <th>Valoración</th>
          </tr>
        </thead>
        <tbody>
          {filas.map(f => (
            <tr key={f.local.id} className="fila-local" onClick={() => onLocal(f.local.id)}>
              <td>
                <strong>{f.local.nombre}</strong>
              </td>
              <td>
                {f.meses.map((m: any) => (
                  <div key={m.mes} className="small">
                    {nombreMes(m.mes)}:{' '}
                    {m.falta.length === 0 ? (
                      <span className="estado verde">completo</span>
                    ) : (
                      <span className={m.vencido ? 'estado rojo' : 'muted'}>falta {m.falta.join(', ')}</span>
                    )}
                  </div>
                ))}
              </td>
              <td className="n">{f.semanas}</td>
              <td className="n">{f.visitas}</td>
              <td className="n">
                <span className={f.fichas < 2 ? 'estado ambar' : ''}>{f.fichas}</span>
                {f.fichas < 2 && <div className="small muted">mín. 2</div>}
              </td>
              <td>{f.cualitativa === null ? <span className="muted small">pendiente</span> : f.cualitativa}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!pendiente && <p className="small estado verde">No falta nada de los meses ya cerrados.</p>}
    </section>
  );
}

function Local({
  yo,
  localId,
  periodo,
  hasta,
  modelo: modeloVivo,
  catalogo: catalogoVivo,
  locales,
  volver,
}: {
  yo: Yo;
  localId: string;
  periodo: any;
  hasta: string;
  modelo: any;
  catalogo: any[];
  locales: any[];
  volver?: () => void;
}) {
  const [calc, setCalc] = useState<any>(null);
  const [datos, setDatos] = useState<any>(null);
  const [err, setErr] = useState('');
  const [vista, setVista] = useState<'seguimiento' | 'checklist' | 'checklist-dir' | 'datos' | 'cierre' | 'evolucion'>('seguimiento');
  const local = locales.find(l => l.id === localId);
  const cerrado = periodo.pagos_cerrados;
  // En un trimestre cerrado mandan las reglas, las líneas y el Manager de entonces, no los de hoy.
  const modelo = datos?.foto?.modelo ?? modeloVivo;
  const catalogo = datos?.foto?.catalogo ?? catalogoVivo;
  const manager = datos?.foto ? datos.foto.manager : local?.manager;
  const cargar = useCallback(() => {
    setErr('');
    api(`calculo/${localId}/${periodo.id}?corte=${encodeURIComponent(hasta || 'T')}`)
      .then(setCalc)
      .catch(e => {
        setCalc(null);
        setErr(e.message);
      });
    api(`datos/${localId}/${periodo.id}`)
      .then(setDatos)
      .catch(() => setDatos(null));
  }, [localId, periodo.id, hasta]);
  useEffect(() => {
    // Al cambiar de trimestre no puede quedar en pantalla nada del anterior.
    setCalc(null);
    setDatos(null);
  }, [localId, periodo.id]);
  useEffect(cargar, [cargar]);
  const ilustrativo =
    (datos &&
      [datos.meses, datos.uber, datos.configuracion?.niveles].some((xs: any[]) => xs?.some?.((x: any) => x?.autor === 'ILUSTRATIVO'))) ||
    datos?.configuracion?.config?.autor === 'ILUSTRATIVO';
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
        {volver && (
          <button className="btn sec peq" onClick={volver}>
            ← Todos los locales
          </button>
        )}
        <h1>
          {local?.nombre ?? localId}
          {manager ? <span className="muted"> · {manager}</span> : null}
        </h1>
        <span className="muted">
          {periodo.nombre} · {textoCorte(periodo, hasta || 'T')}
        </span>
      </div>
      <div className="pestanas">
        <button className={vista === 'seguimiento' ? 'activa' : ''} onClick={() => setVista('seguimiento')}>
          Seguimiento
        </button>
        <button className={vista === 'checklist' ? 'activa' : ''} onClick={() => setVista('checklist')}>
          Checklist semanal
        </button>
        {yo.rol === 'DIRECCION' && (
          <button className={vista === 'checklist-dir' ? 'activa' : ''} onClick={() => setVista('checklist-dir')}>
            Checklist Dirección
          </button>
        )}
        {yo.rol === 'DIRECCION' && (
          <button className={vista === 'datos' ? 'activa' : ''} onClick={() => setVista('datos')}>
            {cerrado ? 'Datos cargados' : 'Cargar datos y configurar'}
          </button>
        )}
        {yo.rol === 'DIRECCION' && (
          <button className={vista === 'cierre' ? 'activa' : ''} onClick={() => setVista('cierre')}>
            Cierre del trimestre
          </button>
        )}
        <button className={vista === 'evolucion' ? 'activa' : ''} onClick={() => setVista('evolucion')}>
          Histórico
        </button>
      </div>
      {cerrado && (
        <div className="aviso">
          {periodo.nombre} tiene los pagos cerrados desde el {cerrado.ts.slice(0, 10)}: se ve tal como se pagó y ya no se puede modificar.
        </div>
      )}
      {ilustrativo && (
        <div className="aviso">
          Este local tiene datos o umbrales marcados como ilustrativos (sembrado de ejemplo). No son cifras de la empresa: sustitúyelos por
          los de la carta de objetivos y los reales.
        </div>
      )}
      {err && (
        <div className="error">
          {err}
          {yo.rol === 'DIRECCION' && ' — completa la configuración en «Cargar datos y configurar».'}
        </div>
      )}
      {vista === 'evolucion' && <Evolucion localId={localId} />}
      {vista === 'seguimiento' && calc && <Detalle calc={calc} modelo={modelo} rol={yo.rol} />}
      {vista === 'checklist' && datos && (
        <Checklist
          key={`m-${periodo.id}`}
          soloLectura={!!cerrado}
          rol={yo.rol}
          diasEdicion={modelo?.diasEdicionChecklist ?? 5}
          periodoInicio={periodo.inicio}
          localId={localId}
          localNombre={local?.nombre ?? localId}
          periodoId={periodo.id}
          catalogo={catalogo}
          existentes={datos.checklists}
          nombre={yo.nombre}
          onGuardado={cargar}
        />
      )}
      {vista === 'checklist-dir' && datos && yo.rol === 'DIRECCION' && (
        <Checklist
          key={`d-${periodo.id}`}
          soloLectura={!!cerrado}
          tipo="DIRECCION"
          periodoInicio={periodo.inicio}
          localId={localId}
          localNombre={local?.nombre ?? localId}
          periodoId={periodo.id}
          catalogo={catalogo}
          existentes={datos.checklistsDireccion ?? []}
          nombre={yo.nombre}
          onGuardado={cargar}
        />
      )}
      {vista === 'datos' && datos && yo.rol === 'DIRECCION' && (
        <Entrada
          key={periodo.id}
          soloLectura={!!cerrado}
          localId={localId}
          periodoId={periodo.id}
          meses={periodo.meses}
          datos={datos}
          modelo={modelo}
          catalogo={catalogo}
          nombre={yo.nombre}
          onCambio={cargar}
        />
      )}
      {vista === 'cierre' && datos && yo.rol === 'DIRECCION' && (
        <Cierre
          soloLectura={!!cerrado}
          localId={localId}
          periodoId={periodo.id}
          periodoNombre={periodo.nombre}
          localNombre={local?.nombre ?? localId}
          kpis={modelo?.kpis ?? []}
          datos={datos}
          onCambio={cargar}
        />
      )}
    </>
  );
}

function Cierre({
  localId,
  periodoId,
  periodoNombre,
  localNombre,
  kpis,
  datos,
  onCambio,
  soloLectura = false,
}: {
  soloLectura?: boolean;
  localId: string;
  periodoId: string;
  periodoNombre: string;
  localNombre: string;
  kpis: any[];
  datos: any;
  onCambio: () => void;
}) {
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [msg, setMsg] = useState('');
  const liq = datos.liquidacion;
  return (
    <section className="panel">
      <h2>Cierre del trimestre</h2>
      <p className="small muted">
        T+15: extracción con fecha documentada, neutralizaciones y cálculo definitivo. El cierre guarda una foto del resultado con la fecha
        de extracción; lo que se pague sale de esa foto, no del cálculo en vivo. Se puede repetir si hay reclamación estimada.
      </p>
      {liq && (
        <div className="ok">
          Liquidación cerrada el {liq.ts.slice(0, 10)} por {liq.cerrada_por} con extracción del {liq.fecha_extraccion}:{' '}
          <strong>{eur(liq.resultado.pago)}</strong> ({num(liq.resultado.logroPonderado)} % · {liq.resultado.llavesCumplidas} de 4 llaves).
        </div>
      )}
      {liq && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '10px 0 14px' }}>
          <button className="btn sec" onClick={() => descargarPdf(docLiquidacion(liq, localNombre, periodoNombre, kpis))}>
            Descargar PDF del cierre
          </button>
          <button className="btn sec" onClick={() => compartirDrive(docLiquidacion(liq, localNombre, periodoNombre, kpis))}>
            Drive
          </button>
        </div>
      )}
      {!soloLectura && (
        <div className="form">
          <label>
            Fecha de extracción de datos
            <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} />
          </label>
          <div>
            <button
              className="btn"
              onClick={async () => {
                try {
                  const r = await post(`liquidar/${localId}/${periodoId}`, { fecha_extraccion: fecha });
                  setMsg(`Cerrado: ${eur(r.resultado.pago)}.`);
                  onCambio();
                } catch (e: any) {
                  setMsg(e.message);
                  if (/Faltan datos/.test(e.message) && confirm(`${e.message}\n\n¿Cerrar de todas formas, con esos indicadores a 0?`)) {
                    try {
                      const r = await post(`liquidar/${localId}/${periodoId}`, { fecha_extraccion: fecha, forzar: true });
                      setMsg(`Cerrado forzando: ${eur(r.resultado.pago)}.`);
                      onCambio();
                    } catch (e2: any) {
                      setMsg(e2.message);
                    }
                  }
                }
              }}
            >
              {liq ? 'Volver a cerrar (sustituye la foto)' : 'Cerrar liquidación'}
            </button>
          </div>
        </div>
      )}
      {msg && <p>{msg}</p>}
    </section>
  );
}
