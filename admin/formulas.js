// ============================================================
//  YCA Cerámica — Admin: Fórmulas
//  Archivo independiente: no modifica script.js.
//  Depende de: script.js (API, getSesion, toast, cargarSeccion)
//  Cada fórmula = categoría + código (automático o propio) + componentes (material y cantidad).
//  Backend (Código.gs): getFormulasAdmin, guardarCategoriaFormula,
//    eliminarCategoriaFormula, reordenarCategoriasFormulas,
//    crearCategoriasInicialesFormulas, guardarFormula,
//    eliminarFormula, reordenarFormulas
//  Usa la misma sesión y el mismo token del panel: no hay login propio.
// ============================================================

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

// Representación compacta: "Tz 50 + F 25 + Base Alc." (solo lo ingresado)
function fmTexto(comps) {
  return comps.filter(function (c) { return c.material })
    .map(function (c) { return c.cantidad ? c.material + ' ' + c.cantidad : c.material }).join(' + ')
}

// Cantidad: vacía, o número con punto o coma decimal
function fmCantidadOk(q) { return q === '' || /^\d+([.,]\d+)?$/.test(q) }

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
      '<input class="admin-buscador" id="fmBuscar" placeholder="Buscar por código o material (Tz, cuarzo, CuO...)" oninput="fmFiltrar()" value="' + fmEsc(_fm.busqueda) + '">' +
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
    return fmNorm([f.codigo].concat((f.componentes || []).map(function (c) { return c.material })).join(' ')).indexOf(q) >= 0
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
    var texto = f.texto || fmTexto(f.componentes || [])
    return '<div class="fm-card' + (f.publicado ? '' : ' fm-card-oculta') + '">' +
      '<div class="fm-card-info">' +
        '<div class="fm-card-cab"><span class="fm-card-codigo">' + fmEsc(f.codigo || 'Sin código') + '</span>' +
          '<span class="estado-badge ' + (f.publicado ? 'activo' : 'pausado') + '">' + (f.publicado ? 'Publicada' : 'Oculta') + '</span></div>' +
        (texto ? '<div class="fm-card-texto">' + fmEsc(texto) + '</div>' : '<div class="fm-card-texto fm-card-vacia">(sin componentes — editala para completarla)</div>') +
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
  fmConfirmar('¿Eliminar fórmula?', 'Se eliminará ' + (f.codigo || 'la fórmula') + ' de forma definitiva y su código no se volverá a usar. Si solo querés que no se vea en la web, ocultala.', 'Eliminar', async function () {
    try {
      var r = await fmPost('eliminarFormula', { id: f.id })
      if (!r.ok) { toast('❌ ' + (r.error || 'Error'), 'err'); return }
      await cargarFormulasAdmin()
      toast('✅ Fórmula eliminada', 'ok')
    } catch (e) { toast('❌ Error de conexión', 'err') }
  })
}

// ── Modal de fórmula ─────────────────────────────────────────
// Solo: categoría, código (automático) y componentes (material + cantidad).

function fmFilaComponente(c) {
  c = c || {}
  return '<div class="fm-comp">' +
    '<input class="fm-comp-material" maxlength="120" list="fmMateriales" autocomplete="off" placeholder="Material (ej: Tz, F, CuO)" aria-label="Material" value="' + fmEsc(c.material || '') + '">' +
    '<input class="fm-comp-cant" maxlength="30" inputmode="decimal" autocomplete="off" placeholder="Cantidad" aria-label="Cantidad" value="' + fmEsc(c.cantidad || '') + '">' +
    '<button type="button" class="fm-comp-quitar" title="Quitar componente" aria-label="Quitar componente"><i class="fa-solid fa-xmark"></i></button>' +
  '</div>'
}

function fmAgregarComponente(foco) {
  var cont = document.getElementById('fmComps')
  if (!cont) return
  cont.insertAdjacentHTML('beforeend', fmFilaComponente())
  if (foco) { var f = cont.querySelectorAll('.fm-comp'); f[f.length - 1].querySelector('.fm-comp-material').focus() }
}

function fmLeerComponentes() {
  var out = []
  document.querySelectorAll('#fmComps .fm-comp').forEach(function (fila) {
    out.push({
      material: fila.querySelector('.fm-comp-material').value.trim(),
      cantidad: fila.querySelector('.fm-comp-cant').value.trim()
    })
  })
  return out
}

function fmActualizarVista() {
  var el = document.getElementById('fmPreview')
  if (!el) return
  var t = fmTexto(fmLeerComponentes())
  el.textContent = t || 'La fórmula aparecerá acá a medida que cargues los componentes'
  el.classList.toggle('vacia', !t)
}

// Materiales ya usados (sin repetir) para autocompletar y escribir parejo
function fmMaterialesUsados() {
  var vistos = {}, lista = []
  _fm.forms.forEach(function (f) {
    (f.componentes || []).forEach(function (c) {
      var k = fmNorm(c.material).trim()
      if (k && !vistos[k]) { vistos[k] = 1; lista.push(c.material) }
    })
  })
  return lista.sort(function (a, b) { return a.localeCompare(b, 'es') })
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

  var comps = f && f.componentes && f.componentes.length ? f.componentes : [{}, {}, {}, {}]

  document.getElementById('modalFmFormulaBody').innerHTML =
    '<div class="fm-fila-cc">' +
      '<div class="mform-grupo"><label>Categoría *</label><select id="fmFCat">' + opciones + '</select></div>' +
      '<div class="mform-grupo"><label>Código</label><input id="fmFCodigo" maxlength="30" autocomplete="off" placeholder="Automático (FOR-001…)" value="' + fmEsc(f ? f.codigo : '') + '"></div>' +
    '</div>' +
    '<div class="lab-hint fm-hint-codigo">Código automático si lo dejás vacío. Podés escribir uno propio (ej. BASE-ALC), siempre que no se repita.</div>' +
    '<div class="mform-grupo"><label>Componentes</label>' +
      '<div class="fm-comp-cab"><span>Material</span><span>Cantidad</span><span></span></div>' +
      '<div id="fmComps">' + comps.map(fmFilaComponente).join('') + '</div>' +
      '<datalist id="fmMateriales">' + fmMaterialesUsados().map(function (m) { return '<option value="' + fmEsc(m) + '">' }).join('') + '</datalist>' +
      '<button type="button" class="lab-btn-add fm-add" onclick="fmAgregarComponente(true)"><i class="fa-solid fa-plus"></i> Agregar componente</button>' +
      '<div class="fm-preview vacia" id="fmPreview"></div>' +
      '<div class="lab-hint">Cantidad opcional (ej. “Base Alc.” sin cantidad). Decimales con coma o punto. Enter pasa al siguiente campo.</div>' +
    '</div>'

  var comp = document.getElementById('fmComps')
  comp.addEventListener('input', fmActualizarVista)
  comp.addEventListener('click', function (ev) {
    var b = ev.target.closest('.fm-comp-quitar')
    if (!b) return
    var fila = b.closest('.fm-comp')
    fila.parentNode.removeChild(fila)
    if (!comp.querySelector('.fm-comp')) fmAgregarComponente(false)    // siempre queda al menos una fila
    fmActualizarVista()
  })
  comp.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter') return
    var el = ev.target, fila = el.closest('.fm-comp')
    if (!fila) return
    ev.preventDefault()
    if (el.classList.contains('fm-comp-material')) { fila.querySelector('.fm-comp-cant').focus(); return }
    if (!el.classList.contains('fm-comp-cant')) return
    var sig = fila.nextElementSibling
    if (!sig) { fmAgregarComponente(true); return }
    sig.querySelector('.fm-comp-material').focus()
  })
  fmActualizarVista()
  fmAbrir('modalFmFormula')
  document.getElementById('modalFmFormulaBody').scrollTop = 0
  setTimeout(function () { var m = document.querySelector('#fmComps .fm-comp-material'); if (m && !f) m.focus() }, 50)
}

function fmCerrarFormula() { fmCerrar('modalFmFormula'); _fmForm = null }
function fmCerrarCategoria() { fmCerrar('modalFmCategoria'); _fmCatForm = null }

async function fmGuardarFormula() {
  if (_fmOcupado) return
  var comps = fmLeerComponentes()
  for (var i = 0; i < comps.length; i++) {
    var c = comps[i]
    if (!c.material && c.cantidad) { toast('⚠️ La fila ' + (i + 1) + ' tiene cantidad pero no material', 'err'); return }
    if (!fmCantidadOk(c.cantidad)) { toast('⚠️ Cantidad no válida en “' + c.material + '”: usá números, con coma o punto decimal', 'err'); return }
  }
  comps = comps.filter(function (c) { return c.material })
  if (!comps.length) { toast('⚠️ Cargá al menos un componente', 'err'); return }

  var fila = { categoria_id: document.getElementById('fmFCat').value, componentes: comps,
               codigo: document.getElementById('fmFCodigo').value.trim() }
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
    toast('✅ Fórmula ' + r.codigo + ' guardada', 'ok')
  } catch (e) { toast('❌ Error de conexión', 'err') }
  finally { _fmOcupado = false; btn.classList.remove('cargando') }
}
