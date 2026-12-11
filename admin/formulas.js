// ============================================================
//  YCA Cerámica — Admin: Fórmulas
//  Archivo independiente: no modifica script.js.
//  Depende de: script.js (API, getSesion, toast, cargarSeccion)
//  Backend (Código.gs): getFormulasAdmin, guardarCategoriaFormula,
//    eliminarCategoriaFormula, reordenarCategoriasFormulas,
//    crearCategoriasInicialesFormulas, guardarFormula,
//    eliminarFormula, reordenarFormulas
//  Usa la misma sesión y el mismo token del panel: no hay login propio.
// ============================================================

var UNIDADES_FORMULAS = ['%', 'g', 'kg', 'ml', 'l', 'partes', 'unid.']

var _fm = { cats: [], forms: [], catSel: null, busqueda: '', cargado: false }
var _fmForm = null        // estado del modal de fórmula abierto
var _fmCatForm = null     // estado del modal de categoría abierto
var _fmConfirmFn = null
var _fmOcupado = false    // evita doble envío

// ── Enganche con el router de secciones (sin tocar script.js) ──
;(function () {
  var original = window.cargarSeccion
  if (typeof original !== 'function') { console.error('formulas.js: cargarSeccion no encontrada'); return }
  window.cargarSeccion = async function (nombre) {
    if (nombre === 'formulas') { await cargarFormulasAdmin(); return }
    return original.apply(this, arguments)
  }
})()

// ── Utilidades ───────────────────────────────────────────────

function fmEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function fmPost(action, payload) {
  var sesion = getSesion()
  var body = Object.assign({ action: action, token: sesion && sesion.token }, payload || {})
  return fetch(API, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json() })
}

function fmCerrar(idModal) { var m = document.getElementById(idModal); if (m) m.style.display = 'none' }
function fmAbrir(idModal) { var m = document.getElementById(idModal); if (m) m.style.display = 'flex' }

function fmCat(id) {
  for (var i = 0; i < _fm.cats.length; i++) if (String(_fm.cats[i].id) === String(id)) return _fm.cats[i]
  return null
}
function fmFormula(id) {
  for (var i = 0; i < _fm.forms.length; i++) if (String(_fm.forms[i].id) === String(id)) return _fm.forms[i]
  return null
}
function fmDeCategoria(catId) {
  return _fm.forms.filter(function (f) { return String(f.categoria_id) === String(catId) })
    .sort(function (a, b) { return (a.orden || 0) - (b.orden || 0) })
}

// Normaliza para búsquedas: minúsculas y sin acentos
function fmNorm(s) {
  s = String(s == null ? '' : s).toLowerCase()
  try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '') } catch (e) {}
  return s
}

// Suma de cantidades si todas son numéricas y comparten unidad (para chequear que "sumen 100")
function fmTotal(filas) {
  var llenas = filas.filter(function (c) { return c.nombre || c.cantidad })
  if (llenas.length < 2) return null
  var unidad = null, suma = 0
  for (var i = 0; i < llenas.length; i++) {
    var c = llenas[i]
    var txt = String(c.cantidad || '').trim()
    if (!/^\d+([.,]\d+)?$/.test(txt)) return null
    var u = String(c.unidad || '').trim()
    if (unidad === null) unidad = u
    else if (u !== unidad) return null
    suma += parseFloat(txt.replace(',', '.'))
  }
  return { suma: Math.round(suma * 1000) / 1000, unidad: unidad || '' }
}

// ── Carga y render ───────────────────────────────────────────

async function cargarFormulasAdmin() {
  var load = document.getElementById('loading-formulas')
  if (load) load.style.display = 'block'
  try {
    var sesion = getSesion()
    var res = await fetch(API + '?action=getFormulasAdmin&token=' + encodeURIComponent(sesion.token) + '&t=' + Date.now())
    var data = await res.json()
    if (!data.ok) throw new Error(data.error || 'Error')
    _fm.cats = data.categorias || []
    _fm.forms = data.formulas || []
    _fm.cargado = true
    if (!fmCat(_fm.catSel)) _fm.catSel = _fm.cats.length ? _fm.cats[0].id : null
    fmRender()
  } catch (e) {
    toast('❌ No se pudieron cargar las fórmulas', 'err')
    var c = document.getElementById('fm-contenido')
    if (c && !_fm.cargado) c.innerHTML = '<div class="vacio"><i class="fa-solid fa-triangle-exclamation"></i><p>No se pudo cargar. Probá con “Actualizar”.</p></div>'
  } finally {
    if (load) load.style.display = 'none'
  }
}

function fmSelCategoria(id) {
  _fm.catSel = id
  _fm.busqueda = ''
  fmRender()
}

function fmFiltrar() {
  var i = document.getElementById('fmBuscar')
  _fm.busqueda = i ? i.value : ''
  fmRenderLista()
}

function fmRender() {
  var cont = document.getElementById('fm-contenido')
  if (!cont) return

  if (!_fm.cats.length) {
    cont.innerHTML =
      '<div class="vacio fm-vacio"><i class="fa-solid fa-scroll"></i>' +
      '<p>Todavía no hay categorías</p>' +
      '<span class="fm-vacio-sub">Creá las categorías de tu biblioteca (por ejemplo Esmaltes, Engobes, Pastas) y después cargá las fórmulas dentro de cada una.</span>' +
      '<div class="fm-vacio-acc">' +
        '<button class="btn-guardar-modal" onclick="fmCrearIniciales()"><i class="fa-solid fa-wand-magic-sparkles"></i> Crear Esmaltes, Engobes y Pastas</button>' +
        '<button class="btn-cancelar" onclick="fmAbrirCategoria()"><i class="fa-solid fa-folder-plus"></i> Crear una categoría propia</button>' +
      '</div></div>'
    return
  }

  var tabs = _fm.cats.map(function (c, i) {
    var activa = String(c.id) === String(_fm.catSel)
    return '<button type="button" class="fm-tab' + (activa ? ' activo' : '') + (c.activa ? '' : ' oculta') + '" onclick="fmSelCategoria(\'' + fmEsc(c.id) + '\')">' +
      (c.activa ? '' : '<i class="fa-solid fa-eye-slash" title="Categoría oculta"></i> ') +
      fmEsc(c.nombre) + ' <span>' + (c.formulas_count || 0) + '</span></button>'
  }).join('')

  var cat = fmCat(_fm.catSel)
  var idx = _fm.cats.indexOf(cat)
  var cid = fmEsc(cat.id)

  cont.innerHTML =
    '<div class="fm-tabs" role="tablist">' + tabs + '</div>' +
    '<div class="fm-cat-panel">' +
      '<div class="fm-cat-info">' +
        '<div class="fm-cat-nombre">' + fmEsc(cat.nombre) +
          ' <span class="estado-badge ' + (cat.activa ? 'activo' : 'pausado') + '">' + (cat.activa ? 'Visible' : 'Oculta') + '</span></div>' +
        (cat.descripcion ? '<div class="fm-cat-desc">' + fmEsc(cat.descripcion) + '</div>' : '') +
        (!cat.activa ? '<div class="fm-cat-aviso"><i class="fa-solid fa-circle-info"></i> Mientras la categoría esté oculta, sus fórmulas no se ven en la web.</div>' : '') +
      '</div>' +
      '<div class="fm-acc">' +
        '<button class="fm-btn" title="Mover categoría a la izquierda" ' + (idx === 0 ? 'disabled' : '') + ' onclick="fmMoverCategoria(\'' + cid + '\',-1)"><i class="fa-solid fa-arrow-left"></i></button>' +
        '<button class="fm-btn" title="Mover categoría a la derecha" ' + (idx === _fm.cats.length - 1 ? 'disabled' : '') + ' onclick="fmMoverCategoria(\'' + cid + '\',1)"><i class="fa-solid fa-arrow-right"></i></button>' +
        '<button class="fm-btn" title="Editar categoría" onclick="fmAbrirCategoria(\'' + cid + '\')"><i class="fa-solid fa-pen"></i></button>' +
        '<button class="fm-btn" title="' + (cat.activa ? 'Ocultar categoría' : 'Mostrar categoría') + '" onclick="fmToggleCategoria(\'' + cid + '\')"><i class="fa-solid ' + (cat.activa ? 'fa-eye-slash' : 'fa-eye') + '"></i></button>' +
        '<button class="fm-btn fm-btn-borrar" title="Eliminar categoría" onclick="fmPedirEliminarCategoria(\'' + cid + '\')"><i class="fa-solid fa-trash"></i></button>' +
      '</div>' +
    '</div>' +
    '<div class="admin-buscador-wrapper fm-buscador">' +
      '<i class="fa-solid fa-magnifying-glass"></i>' +
      '<input class="admin-buscador" id="fmBuscar" placeholder="Buscar en esta categoría por nombre, código o componente..." oninput="fmFiltrar()" value="' + fmEsc(_fm.busqueda) + '">' +
    '</div>' +
    '<div id="fm-lista"></div>'
  fmRenderLista()
}

function fmRenderLista() {
  var lista = document.getElementById('fm-lista')
  if (!lista) return
  var cat = fmCat(_fm.catSel)
  if (!cat) { lista.innerHTML = ''; return }
  var todas = fmDeCategoria(cat.id)
  var q = fmNorm(_fm.busqueda).trim()
  var items = todas
  if (q) items = todas.filter(function (f) {
    var texto = fmNorm([f.nombre, f.codigo].concat((f.componentes || []).map(function (c) { return c.nombre })).join(' '))
    return texto.indexOf(q) >= 0
  })

  if (!todas.length) {
    lista.innerHTML = '<div class="vacio"><i class="fa-solid fa-flask"></i><p>Esta categoría todavía no tiene fórmulas</p>' +
      '<button class="btn-guardar-modal fm-vacio-btn" onclick="fmAbrirFormula(null,\'' + fmEsc(cat.id) + '\')"><i class="fa-solid fa-plus"></i> Crear la primera fórmula</button></div>'
    return
  }
  if (!items.length) {
    lista.innerHTML = '<div class="vacio"><i class="fa-solid fa-magnifying-glass"></i><p>No hay resultados para esa búsqueda</p></div>'
    return
  }

  var puedeOrdenar = !q
  lista.innerHTML = items.map(function (f, i) {
    var id = fmEsc(f.id)
    var n = (f.componentes || []).length
    var meta = [fmEsc(f.codigo || ''), n + (n === 1 ? ' componente' : ' componentes')]
    if (f.temperatura) meta.push(fmEsc(f.temperatura))
    return '<div class="fm-card' + (f.publicado ? '' : ' fm-card-oculta') + '">' +
      '<div class="fm-card-info">' +
        '<div class="fm-card-nombre">' + fmEsc(f.nombre) + '</div>' +
        '<div class="fm-card-meta">' + meta.filter(Boolean).join(' · ') + '</div>' +
        '<span class="estado-badge ' + (f.publicado ? 'activo' : 'pausado') + '">' + (f.publicado ? 'Publicada' : 'Oculta') + '</span>' +
      '</div>' +
      '<div class="fm-acc">' +
        (puedeOrdenar ? '<button class="fm-btn" title="Subir" ' + (i === 0 ? 'disabled' : '') + ' onclick="fmMoverFormula(\'' + id + '\',-1)"><i class="fa-solid fa-arrow-up"></i></button>' +
                        '<button class="fm-btn" title="Bajar" ' + (i === items.length - 1 ? 'disabled' : '') + ' onclick="fmMoverFormula(\'' + id + '\',1)"><i class="fa-solid fa-arrow-down"></i></button>' : '') +
        '<button class="fm-btn" title="Editar" onclick="fmAbrirFormula(\'' + id + '\')"><i class="fa-solid fa-pen"></i></button>' +
        '<button class="fm-btn" title="' + (f.publicado ? 'Ocultar de la web' : 'Publicar en la web') + '" onclick="fmTogglePublicada(\'' + id + '\')"><i class="fa-solid ' + (f.publicado ? 'fa-eye-slash' : 'fa-eye') + '"></i></button>' +
        '<button class="fm-btn fm-btn-borrar" title="Eliminar" onclick="fmPedirEliminarFormula(\'' + id + '\')"><i class="fa-solid fa-trash"></i></button>' +
      '</div>' +
    '</div>'
  }).join('')
}

// ── Confirmaciones (modales propios, sin confirm()) ──────────

function fmConfirmar(titulo, mensaje, textoBoton, fn, soloAviso) {
  _fmConfirmFn = fn || null
  document.getElementById('fmConfirmTitulo').textContent = titulo
  document.getElementById('fmConfirmMensaje').textContent = mensaje
  var ok = document.getElementById('fmConfirmBoton')
  ok.textContent = textoBoton || 'Confirmar'
  ok.style.display = soloAviso ? 'none' : ''
  document.getElementById('fmConfirmCancelar').textContent = soloAviso ? 'Entendido' : 'Cancelar'
  fmAbrir('modalFmConfirm')
}
function fmConfirmarOk() {
  fmCerrar('modalFmConfirm')
  var fn = _fmConfirmFn; _fmConfirmFn = null
  if (fn) fn()
}

// ── Categorías ───────────────────────────────────────────────

async function fmCrearIniciales() {
  if (_fmOcupado) return
  _fmOcupado = true
  try {
    var r = await fmPost('crearCategoriasInicialesFormulas')
    if (!r.ok) { toast('❌ ' + (r.error || 'Error'), 'err'); return }
    await cargarFormulasAdmin()
    toast('✅ Categorías creadas', 'ok')
  } catch (e) { toast('❌ Error de conexión', 'err') }
  finally { _fmOcupado = false }
}

function fmAbrirCategoria(id) {
  var cat = id ? fmCat(id) : null
  _fmCatForm = { cat: cat }
  document.getElementById('modalFmCategoriaTitulo').textContent = cat ? 'Editar categoría' : 'Nueva categoría'
  document.getElementById('modalFmCategoriaBody').innerHTML =
    '<div class="mform-grupo"><label>Nombre *</label>' +
      '<input id="fmCatNombre" maxlength="60" placeholder="Ej: Esmaltes" value="' + fmEsc(cat ? cat.nombre : '') + '"></div>' +
    '<div class="mform-grupo"><label>Descripción <small>(opcional, se muestra en la web)</small></label>' +
      '<textarea id="fmCatDesc" rows="2" maxlength="300" placeholder="Una línea que explique qué hay en esta categoría">' + fmEsc(cat ? cat.descripcion : '') + '</textarea></div>' +
    '<div class="elaboracion-config-box">' +
      '<div><div class="elaboracion-config-titulo">🌐 Categoría visible</div>' +
      '<div class="elaboracion-config-desc">Si la ocultás, ella y sus fórmulas dejan de verse en la web.</div></div>' +
      '<label class="toggle-switch"><input type="checkbox" id="fmCatActiva"' + (!cat || cat.activa ? ' checked' : '') + '><span class="toggle-slider"></span></label>' +
    '</div>'
  fmAbrir('modalFmCategoria')
  setTimeout(function () { var i = document.getElementById('fmCatNombre'); if (i) i.focus() }, 50)
}

async function fmGuardarCategoria() {
  if (_fmOcupado) return
  var nombre = document.getElementById('fmCatNombre').value.trim()
  if (!nombre) { toast('⚠️ Escribí el nombre de la categoría', 'err'); return }
  var fila = {
    nombre: nombre,
    descripcion: document.getElementById('fmCatDesc').value.trim(),
    activa: document.getElementById('fmCatActiva').checked
  }
  if (_fmCatForm && _fmCatForm.cat) fila.id = _fmCatForm.cat.id
  var btn = document.getElementById('btnFmGuardarCategoria')
  _fmOcupado = true; btn.classList.add('cargando')
  try {
    var r = await fmPost('guardarCategoriaFormula', { fila: fila })
    if (!r.ok) { toast('❌ ' + (r.error || 'No se pudo guardar'), 'err'); return }
    _fm.catSel = r.id
    fmCerrar('modalFmCategoria')
    await cargarFormulasAdmin()
    toast('✅ Categoría guardada', 'ok')
  } catch (e) { toast('❌ Error de conexión', 'err') }
  finally { _fmOcupado = false; btn.classList.remove('cargando') }
}

async function fmToggleCategoria(id) {
  var cat = fmCat(id)
  if (!cat || _fmOcupado) return
  _fmOcupado = true
  try {
    var r = await fmPost('guardarCategoriaFormula', { fila: { id: cat.id, activa: !cat.activa } })
    if (!r.ok) { toast('❌ ' + (r.error || 'Error'), 'err'); return }
    await cargarFormulasAdmin()
    toast(r.activa ? '✅ Categoría visible' : '✅ Categoría oculta', 'ok')
  } catch (e) { toast('❌ Error de conexión', 'err') }
  finally { _fmOcupado = false }
}

function fmPedirEliminarCategoria(id) {
  var cat = fmCat(id)
  if (!cat) return
  var n = cat.formulas_count || 0
  if (n > 0) {
    fmConfirmar('No se puede eliminar',
      'La categoría “' + cat.nombre + '” tiene ' + n + (n === 1 ? ' fórmula' : ' fórmulas') +
      '. Para no perderlas, movelas a otra categoría (desde “Editar” de cada fórmula) o eliminalas primero. Si solo querés que no se vea, ocultala.',
      '', null, true)
    return
  }
  fmConfirmar('¿Eliminar categoría?', 'Se eliminará la categoría “' + cat.nombre + '”. Esta acción no se puede deshacer.', 'Eliminar', async function () {
    try {
      var r = await fmPost('eliminarCategoriaFormula', { id: cat.id })
      if (!r.ok) { toast('❌ ' + (r.error || 'Error'), 'err'); return }
      _fm.catSel = null
      await cargarFormulasAdmin()
      toast('✅ Categoría eliminada', 'ok')
    } catch (e) { toast('❌ Error de conexión', 'err') }
  })
}

async function fmMoverCategoria(id, delta) {
  var i = -1
  for (var k = 0; k < _fm.cats.length; k++) if (String(_fm.cats[k].id) === String(id)) i = k
  var j = i + delta
  if (i < 0 || j < 0 || j >= _fm.cats.length || _fmOcupado) return
  var tmp = _fm.cats[i]; _fm.cats[i] = _fm.cats[j]; _fm.cats[j] = tmp
  _fm.cats.forEach(function (c, n) { c.orden = n + 1 })
  fmRender()
  await fmGuardarOrden('reordenarCategoriasFormulas', { ids: _fm.cats.map(function (c) { return c.id }) })
}

// ── Fórmulas ─────────────────────────────────────────────────

async function fmGuardarOrden(action, payload) {
  _fmOcupado = true
  try {
    var r = await fmPost(action, payload)
    if (!r.ok) { toast('❌ ' + (r.error || 'No se pudo guardar el orden'), 'err'); await cargarFormulasAdmin() }
  } catch (e) { toast('❌ Error de conexión', 'err'); await cargarFormulasAdmin() }
  finally { _fmOcupado = false }
}

async function fmMoverFormula(id, delta) {
  var f = fmFormula(id)
  if (!f || _fmOcupado) return
  var hermanas = fmDeCategoria(f.categoria_id)
  var i = hermanas.indexOf(f), j = i + delta
  if (i < 0 || j < 0 || j >= hermanas.length) return
  var tmp = hermanas[i]; hermanas[i] = hermanas[j]; hermanas[j] = tmp
  hermanas.forEach(function (x, n) { x.orden = n + 1 })
  fmRenderLista()
  await fmGuardarOrden('reordenarFormulas', { categoria_id: f.categoria_id, ids: hermanas.map(function (x) { return x.id }) })
}

async function fmTogglePublicada(id) {
  var f = fmFormula(id)
  if (!f || _fmOcupado) return
  _fmOcupado = true
  try {
    var r = await fmPost('guardarFormula', { fila: { id: f.id, publicado: !f.publicado } })
    if (!r.ok) { toast('❌ ' + (r.error || 'Error'), 'err'); return }
    await cargarFormulasAdmin()
    toast(r.publicado ? '✅ Fórmula publicada' : '✅ Fórmula oculta', 'ok')
  } catch (e) { toast('❌ Error de conexión', 'err') }
  finally { _fmOcupado = false }
}

function fmPedirEliminarFormula(id) {
  var f = fmFormula(id)
  if (!f) return
  fmConfirmar('¿Eliminar fórmula?', 'Se eliminará “' + f.nombre + '” de forma definitiva. Esta acción no se puede deshacer. Si solo querés que no se vea en la web, ocultala.', 'Eliminar', async function () {
    try {
      var r = await fmPost('eliminarFormula', { id: f.id })
      if (!r.ok) { toast('❌ ' + (r.error || 'Error'), 'err'); return }
      await cargarFormulasAdmin()
      toast('✅ Fórmula eliminada', 'ok')
    } catch (e) { toast('❌ Error de conexión', 'err') }
  })
}

// ── Modal de fórmula ─────────────────────────────────────────

function fmFilaComponente(c) {
  c = c || {}
  return '<div class="fm-comp">' +
    '<input class="fm-comp-nombre" maxlength="120" placeholder="Material (ej: Cuarzo)" aria-label="Material" value="' + fmEsc(c.nombre || '') + '">' +
    '<input class="fm-comp-cant" maxlength="30" inputmode="decimal" placeholder="Cantidad" aria-label="Cantidad" value="' + fmEsc(c.cantidad || '') + '">' +
    '<input class="fm-comp-unid" maxlength="20" list="fmUnidades" placeholder="Unidad" aria-label="Unidad" value="' + fmEsc(c.unidad === undefined ? '%' : c.unidad) + '">' +
    '<button type="button" class="fm-comp-quitar" title="Quitar componente" aria-label="Quitar componente"><i class="fa-solid fa-xmark"></i></button>' +
  '</div>'
}

function fmAgregarComponente(foco) {
  var cont = document.getElementById('fmComps')
  if (!cont) return
  var filas = cont.querySelectorAll('.fm-comp')
  var unidad = filas.length ? filas[filas.length - 1].querySelector('.fm-comp-unid').value : '%'   // hereda la unidad anterior
  cont.insertAdjacentHTML('beforeend', fmFilaComponente({ unidad: unidad }))
  if (foco) { var ult = cont.querySelectorAll('.fm-comp'); ult[ult.length - 1].querySelector('.fm-comp-nombre').focus() }
  fmActualizarTotal()
}

function fmLeerComponentes() {
  var out = []
  document.querySelectorAll('#fmComps .fm-comp').forEach(function (fila) {
    out.push({
      nombre: fila.querySelector('.fm-comp-nombre').value.trim(),
      cantidad: fila.querySelector('.fm-comp-cant').value.trim(),
      unidad: fila.querySelector('.fm-comp-unid').value.trim()
    })
  })
  return out
}

function fmActualizarTotal() {
  var el = document.getElementById('fmCompTotal')
  if (!el) return
  var t = fmTotal(fmLeerComponentes())
  el.textContent = t ? 'Total: ' + String(t.suma).replace('.', ',') + (t.unidad ? ' ' + t.unidad : '') : ''
}

function fmAbrirFormula(id, catPreset) {
  if (!_fm.cats.length) { toast('⚠️ Primero creá una categoría', 'err'); fmAbrirCategoria(); return }
  var f = id ? fmFormula(id) : null
  _fmForm = { f: f }
  document.getElementById('modalFmFormulaTitulo').textContent = f ? 'Editar fórmula' : 'Nueva fórmula'

  var catActual = f ? f.categoria_id : (catPreset || _fm.catSel || _fm.cats[0].id)
  var opciones = _fm.cats.map(function (c) {
    return '<option value="' + fmEsc(c.id) + '"' + (String(c.id) === String(catActual) ? ' selected' : '') + '>' + fmEsc(c.nombre) + (c.activa ? '' : ' (oculta)') + '</option>'
  }).join('')

  var comps = f && f.componentes && f.componentes.length ? f.componentes : [{}, {}, {}]

  document.getElementById('modalFmFormulaBody').innerHTML =
    '<div class="mform-grupo"><label>Categoría *</label><select id="fmFCat">' + opciones + '</select></div>' +
    '<div class="mform-fila fm-fila-nc">' +
      '<div class="mform-grupo"><label>Nombre *</label><input id="fmFNombre" maxlength="150" placeholder="Ej: Transparente brillante" value="' + fmEsc(f ? f.nombre : '') + '"></div>' +
      '<div class="mform-grupo"><label>Código <small>(opcional)</small></label><input id="fmFCodigo" maxlength="30" placeholder="' + (f && f.codigo ? '' : 'Automático (FOR-001…)') + '" value="' + fmEsc(f ? f.codigo : '') + '"></div>' +
    '</div>' +
    '<div class="mform-grupo"><label>Descripción</label><textarea id="fmFDesc" rows="2" maxlength="3000" placeholder="Qué es, para qué sirve, cómo se ve">' + fmEsc(f ? f.descripcion : '') + '</textarea></div>' +

    '<div class="mform-grupo"><label>Componentes</label>' +
      '<div class="fm-comp-cab"><span>Material</span><span>Cantidad</span><span>Unidad</span><span></span></div>' +
      '<div id="fmComps">' + comps.map(fmFilaComponente).join('') + '</div>' +
      '<datalist id="fmUnidades">' + UNIDADES_FORMULAS.map(function (u) { return '<option value="' + fmEsc(u) + '">' }).join('') + '</datalist>' +
      '<div class="fm-comp-pie">' +
        '<button type="button" class="lab-btn-add" onclick="fmAgregarComponente(true)"><i class="fa-solid fa-plus"></i> Agregar componente</button>' +
        '<span class="fm-total" id="fmCompTotal"></span>' +
      '</div>' +
      '<div class="lab-hint">Las filas vacías se ignoran. Con Enter en “Cantidad” o “Unidad” se agrega otra fila.</div>' +
    '</div>' +

    '<div class="mform-grupo"><label>Temperatura de cocción <small>(si corresponde)</small></label><input id="fmFTemp" maxlength="60" placeholder="Ej: Cono 6 · 1220 °C" value="' + fmEsc(f ? f.temperatura : '') + '"></div>' +
    '<div class="mform-grupo"><label>Observaciones</label><textarea id="fmFObs" rows="3" maxlength="5000" placeholder="Aplicación, espesor, advertencias, resultados…">' + fmEsc(f ? f.observaciones : '') + '</textarea></div>' +
    '<div class="mform-grupo"><label>Procedimiento de preparación</label><textarea id="fmFProc" rows="5" maxlength="20000" placeholder="Paso a paso de la preparación">' + fmEsc(f ? f.procedimiento : '') + '</textarea></div>' +
    '<div class="elaboracion-config-box">' +
      '<div><div class="elaboracion-config-titulo">🌐 Publicar fórmula</div>' +
      '<div class="elaboracion-config-desc">Si está desactivada, no se ve en la web (queda como borrador).</div></div>' +
      '<label class="toggle-switch"><input type="checkbox" id="fmFPublicado"' + (!f || f.publicado ? ' checked' : '') + '><span class="toggle-slider"></span></label>' +
    '</div>'

  var comp = document.getElementById('fmComps')
  comp.addEventListener('input', fmActualizarTotal)
  comp.addEventListener('click', function (ev) {
    var b = ev.target.closest('.fm-comp-quitar')
    if (!b) return
    var fila = b.closest('.fm-comp')
    fila.parentNode.removeChild(fila)
    if (!comp.querySelector('.fm-comp')) fmAgregarComponente(false)    // siempre queda al menos una fila
    fmActualizarTotal()
  })
  comp.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter') return
    var el = ev.target
    if (!el.classList.contains('fm-comp-cant') && !el.classList.contains('fm-comp-unid')) return
    ev.preventDefault()
    var fila = el.closest('.fm-comp')
    var sig = fila.nextElementSibling
    if (!sig) { fmAgregarComponente(true); return }
    sig.querySelector('.fm-comp-nombre').focus()
  })
  fmActualizarTotal()
  fmAbrir('modalFmFormula')
  document.getElementById('modalFmFormulaBody').scrollTop = 0
  setTimeout(function () { var i = document.getElementById('fmFNombre'); if (i && !f) i.focus() }, 50)
}

function fmCerrarFormula() { fmCerrar('modalFmFormula'); _fmForm = null }
function fmCerrarCategoria() { fmCerrar('modalFmCategoria'); _fmCatForm = null }

async function fmGuardarFormula() {
  if (_fmOcupado) return
  var nombre = document.getElementById('fmFNombre').value.trim()
  if (!nombre) { toast('⚠️ Escribí el nombre de la fórmula', 'err'); document.getElementById('fmFNombre').focus(); return }
  var comps = fmLeerComponentes()
  for (var i = 0; i < comps.length; i++) {
    if (!comps[i].nombre && comps[i].cantidad) { toast('⚠️ El componente ' + (i + 1) + ' tiene cantidad pero no material', 'err'); return }
  }
  var fila = {
    categoria_id: document.getElementById('fmFCat').value,
    nombre: nombre,
    codigo: document.getElementById('fmFCodigo').value.trim(),
    descripcion: document.getElementById('fmFDesc').value.trim(),
    componentes: comps.filter(function (c) { return c.nombre }),
    temperatura: document.getElementById('fmFTemp').value.trim(),
    observaciones: document.getElementById('fmFObs').value.trim(),
    procedimiento: document.getElementById('fmFProc').value.trim(),
    publicado: document.getElementById('fmFPublicado').checked
  }
  if (_fmForm && _fmForm.f) fila.id = _fmForm.f.id

  var btn = document.getElementById('btnFmGuardarFormula')
  _fmOcupado = true; btn.classList.add('cargando')
  try {
    var r = await fmPost('guardarFormula', { fila: fila })
    if (!r.ok) { toast('❌ ' + (r.error || 'No se pudo guardar'), 'err'); return }
    _fm.catSel = r.categoria_id
    _fm.busqueda = ''
    fmCerrarFormula()
    await cargarFormulasAdmin()
    toast('✅ Fórmula guardada', 'ok')
  } catch (e) { toast('❌ Error de conexión', 'err') }
  finally { _fmOcupado = false; btn.classList.remove('cargando') }
}
