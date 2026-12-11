// ─────────────────────────────────────────────
// FÓRMULAS — muestrario público
// Lectura pública (sin sesión): Código.gs → getFormulas
// Cada fórmula = código + componentes (material y cantidad opcional).
// ─────────────────────────────────────────────
const API = "https://script.google.com/macros/s/AKfycbzdwN7aMQVLT5qxzOPw78Cnyanu4BBkkiCXESmQN2Sx5SklNB-kQq-Xt2SGb0-Dgfv1/exec"
const CACHE_KEY    = "yca_formulas_v2"
const CACHE_TTL_MS = 5 * 60 * 1000
const COMP_VISIBLES = 10        // más componentes que esto → tarjeta plegada con "Ver completa"

// ─────────────────────────────────────────────
// ESTADO
// ─────────────────────────────────────────────
let categorias = []     // solo las que tienen fórmulas publicadas
let formulas   = []     // con campos de búsqueda precalculados
let catSel     = null
let busqueda   = ""
let hayDatos   = false
let timerBusqueda = null
let selAbierto = false

const $ = id => document.getElementById(id)

// ─────────────────────────────────────────────
// UTILIDADES
// ─────────────────────────────────────────────
function esc(s){
  return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;").replace(/'/g,"&#39;")
}

// Minúsculas y sin acentos: "Óxido" == "oxido"
function norm(s){
  s = String(s == null ? "" : s).toLowerCase()
  try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "") } catch(e){}
  return s
}

function palabras(s){ return norm(s).split(/[^a-z0-9ñ]+/).filter(Boolean) }

function textoFormula(f){
  return f.componentes.map(c => c.cantidad ? `${c.material} ${c.cantidad}` : c.material).join(" + ")
}

// ─────────────────────────────────────────────
// ÍNDICE DE BÚSQUEDA
// Se busca en: código, categoría y todos los materiales.
// Varios términos = todos deben aparecer ("tz zinc").
// Términos de 1–2 letras (Tz, F, Cu) coinciden con el INICIO de una palabra,
// para que "f" no traiga todo lo que tenga una f en cualquier parte.
// ─────────────────────────────────────────────
function indexar(datos){
  const nombreCat = {}
  datos.categorias.forEach(c => { nombreCat[c.id] = c.nombre })
  return datos.formulas.map(f => {
    const mats = f.componentes.map(c => c.material)
    return Object.assign({}, f, {
      _cat: nombreCat[f.categoria_id] || "",
      _texto: textoFormula(f),
      _h: norm([f.codigo, nombreCat[f.categoria_id] || "", ...mats].join(" ")),
      _w: palabras([f.codigo, nombreCat[f.categoria_id] || "", ...mats].join(" "))
    })
  })
}

function terminoCoincide(t, haystack, words){
  return t.length <= 2 ? words.some(w => w.startsWith(t)) : haystack.includes(t)
}

function terminos(q){ return norm(q).split(/\s+/).filter(Boolean) }

function coincide(f, ts){
  return ts.every(t => terminoCoincide(t, f._h, f._w))
}

// ─────────────────────────────────────────────
// CARGA
// ─────────────────────────────────────────────
function aplicarDatos(datos){
  const idx = indexar(datos)
  const conFormulas = new Set(idx.map(f => f.categoria_id))
  categorias = datos.categorias.filter(c => conFormulas.has(c.id))   // las vacías no se muestran
  formulas   = idx
  hayDatos   = formulas.length > 0
  if(!categorias.some(c => c.id === catSel)) catSel = categorias.length ? categorias[0].id : null
}

function leerCache(){
  try {
    const raw = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null")
    if(raw && raw.datos && Date.now() - raw.ts < CACHE_TTL_MS) return raw.datos
  } catch(e){}
  return null
}

function pedirDatos(){
  return fetch(`${API}?action=getFormulas`).then(r => r.json()).then(d => {
    if(!d || d.ok === false || !Array.isArray(d.categorias) || !Array.isArray(d.formulas)) throw new Error("respuesta inválida")
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), datos: d })) } catch(e){}
    return d
  })
}

async function cargar(){
  const cargando = $("fmCargando")
  const cacheado = leerCache()

  if(cacheado){
    // Muestra lo guardado al instante y actualiza en segundo plano: si el
    // administrador ocultó algo, desaparece apenas llega la versión nueva.
    aplicarDatos(cacheado); cargando.style.display = "none"; render(); abrirPorHash()
    pedirDatos().then(d => {
      if(JSON.stringify(d) !== JSON.stringify(cacheado)){ aplicarDatos(d); render() }
    }).catch(() => {})
    return
  }

  cargando.style.display = ""
  try {
    const d = await pedirDatos()
    aplicarDatos(d); cargando.style.display = "none"; render(); abrirPorHash()
  } catch(e){
    cargando.style.display = "none"
    $("fmBuscadorWrap").style.display = "none"; $("fmSelector").style.display = "none"; $("fmResumen").textContent = ""
    $("fmGrid").innerHTML = `
      <div class="fm-vacio" role="alert">
        <i class="fa-solid fa-triangle-exclamation"></i>
        <h2>No pudimos cargar las fórmulas</h2>
        <p>Revisá tu conexión e intentá de nuevo.</p>
        <button type="button" class="fm-btn" id="fmReintentar">Reintentar</button>
      </div>`
    $("fmReintentar").onclick = () => { $("fmGrid").innerHTML = ""; cargar() }
  }
}

// ─────────────────────────────────────────────
// RENDER
// ─────────────────────────────────────────────
function render(){
  const grid = $("fmGrid")
  const wrap = $("fmBuscadorWrap")
  const selector = $("fmSelector")
  const resumen = $("fmResumen")

  if(!hayDatos){
    wrap.style.display = "none"; selector.style.display = "none"; resumen.textContent = ""
    grid.innerHTML = `
      <div class="fm-vacio">
        <i class="fa-solid fa-book-open"></i>
        <h2>Próximamente</h2>
        <p>Estamos preparando el muestrario de fórmulas. Volvé pronto.</p>
      </div>`
    return
  }

  wrap.style.display = "flex"
  const ts = terminos(busqueda)
  const buscando = ts.length > 0
  $("fmLimpiar").style.display = busqueda ? "flex" : "none"

  let lista
  if(buscando){
    selector.style.display = "none"; cerrarSelector(false)
    lista = formulas.filter(f => coincide(f, ts))
    resumen.innerHTML = lista.length
      ? `${lista.length} ${lista.length === 1 ? "fórmula" : "fórmulas"} para «${esc(busqueda.trim())}» en todas las categorías`
      : ""
  } else {
    renderSelector()
    lista = formulas.filter(f => f.categoria_id === catSel)
    const cat = categorias.find(c => c.id === catSel)
    resumen.innerHTML = cat && cat.descripcion ? `<span class="fm-resumen-desc">${esc(cat.descripcion)}</span>` : ""
  }

  if(!lista.length){
    grid.innerHTML = `
      <div class="fm-vacio">
        <i class="fa-solid fa-magnifying-glass"></i>
        <h2>No encontramos fórmulas</h2>
        <p>No hay resultados para «${esc(busqueda.trim())}». Probá con otro material, con su abreviatura o con un código (por ejemplo FOR-001).</p>
        <button type="button" class="fm-btn" id="fmVaciaLimpiar">Ver todas las fórmulas</button>
      </div>`
    $("fmVaciaLimpiar").onclick = limpiarBusqueda
    return
  }

  grid.innerHTML = lista.map((f, i) => tarjeta(f, i, buscando ? ts : [], buscando)).join("")
}

function renderSelector(){
  const cont = $("fmSelector")
  if(!categorias.length){ cont.style.display = "none"; return }
  cont.style.display = "block"
  const cuenta = {}
  formulas.forEach(f => { cuenta[f.categoria_id] = (cuenta[f.categoria_id] || 0) + 1 })
  const activa = categorias.find(c => c.id === catSel) || categorias[0]
  const varias = categorias.length > 1

  $("fmSelValor").textContent  = activa.nombre
  $("fmSelCuenta").textContent = cuenta[activa.id] || 0
  $("fmSelBtn").disabled = !varias                      // con una sola categoría no hay nada que elegir
  cont.classList.toggle("fm-sel-unica", !varias)
  $("fmSelAyuda").style.display = varias ? "" : "none"

  $("fmSelLista").innerHTML = categorias.map(c => `
    <li class="fm-opcion${c.id === activa.id ? " activo" : ""}" role="option" tabindex="-1"
        aria-selected="${c.id === activa.id}" data-cat="${esc(c.id)}">
      <span class="fm-opcion-nombre">${esc(c.nombre)}</span>
      <span class="fm-opcion-cuenta">${cuenta[c.id] || 0}</span>
      <i class="fa-solid fa-check fm-opcion-check" aria-hidden="true"></i>
    </li>`).join("")
  cerrarSelector(false)
}

function abrirSelector(){
  if($("fmSelBtn").disabled) return
  selAbierto = true
  $("fmSelLista").hidden = false
  $("fmSelBtn").setAttribute("aria-expanded", "true")
  $("fmSelector").classList.add("abierto")
  const act = $("fmSelLista").querySelector(".activo") || $("fmSelLista").querySelector(".fm-opcion")
  if(act){
    act.focus()
    try { act.scrollIntoView({ block:"nearest" }) } catch(e){}
  }
}

function cerrarSelector(devolverFoco){
  selAbierto = false
  $("fmSelLista").hidden = true
  $("fmSelBtn").setAttribute("aria-expanded", "false")
  $("fmSelector").classList.remove("abierto")
  if(devolverFoco) $("fmSelBtn").focus()
}

function elegirCategoria(id){
  cerrarSelector(true)
  if(id !== catSel) seleccionarCategoria(id)
}

function componentesHtml(f, ts){
  return f.componentes.map(c => {
    const marcado = ts.length && ts.some(t => terminoCoincide(t, norm(c.material), palabras(c.material)))
    const mat = `<span class="fm-m">${marcado ? `<mark>${esc(c.material)}</mark>` : esc(c.material)}</span>`
    const cant = c.cantidad ? ` <span class="fm-q">${esc(c.cantidad)}</span>` : ""
    return `<span class="fm-c">${mat}${cant}</span>`
  }).join(`<span class="fm-sep"> + </span>`)
}

function tarjeta(f, i, ts, mostrarCategoria){
  const larga = f.componentes.length > COMP_VISIBLES
  return `
    <article class="fm-card" id="${esc(f.codigo)}" data-id="${esc(f.id)}" style="--i:${Math.min(i, 12)}">
      <div class="fm-card-cab">
        <span class="fm-codigo">${esc(f.codigo)}</span>
        ${mostrarCategoria && f._cat ? `<span class="fm-cat" title="${esc(f._cat)}">${esc(f._cat)}</span>` : ""}
        <button type="button" class="fm-copiar" data-copiar="${esc(f.id)}" aria-label="Copiar fórmula ${esc(f.codigo)}" title="Copiar fórmula">
          <i class="fa-regular fa-copy"></i><span>Copiar</span>
        </button>
      </div>
      <p class="fm-comp${larga ? " corta" : ""}">${componentesHtml(f, ts)}</p>
      ${larga ? `<button type="button" class="fm-mas" data-mas="1" aria-expanded="false">Ver completa (${f.componentes.length} componentes)</button>` : ""}
    </article>`
}

// ─────────────────────────────────────────────
// INTERACCIONES
// ─────────────────────────────────────────────
function seleccionarCategoria(id){
  catSel = id; busqueda = ""; $("fmBuscador").value = ""
  render()
}

function limpiarBusqueda(){
  busqueda = ""; const i = $("fmBuscador"); i.value = ""
  render(); i.focus()
}

function copiarTexto(txt){
  if(navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt)
  return new Promise((ok, fail) => {
    const ta = document.createElement("textarea")
    ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0"
    document.body.appendChild(ta); ta.select()
    try { document.execCommand("copy") ? ok() : fail() } catch(e){ fail(e) } finally { document.body.removeChild(ta) }
  })
}

function copiarFormula(btn){
  const f = formulas.find(x => x.id === btn.dataset.copiar)
  if(!f) return
  copiarTexto(`${f.codigo}: ${f._texto}`).then(() => {
    const span = btn.querySelector("span"), icono = btn.querySelector("i")
    btn.classList.add("copiado"); icono.className = "fa-solid fa-check"; if(span) span.textContent = "Copiada"
    setTimeout(() => { btn.classList.remove("copiado"); icono.className = "fa-regular fa-copy"; if(span) span.textContent = "Copiar" }, 1800)
  }).catch(() => {})
}

// Enlace directo: /formulas/#FOR-001
function abrirPorHash(){
  const h = decodeURIComponent((location.hash || "").replace(/^#/, "")).trim().toUpperCase()
  if(!h) return
  const f = formulas.find(x => x.codigo.toUpperCase() === h)
  if(!f) return
  busqueda = ""; $("fmBuscador").value = ""; catSel = f.categoria_id
  render()
  const el = document.getElementById(f.codigo)
  if(el){
    el.classList.add("destacada")
    try { el.scrollIntoView({ block:"center", behavior:"smooth" }) } catch(e){}
    setTimeout(() => el.classList.remove("destacada"), 3500)
  }
}

function iniciarEventos(){
  const input = $("fmBuscador")
  input.addEventListener("input", () => {
    clearTimeout(timerBusqueda)
    timerBusqueda = setTimeout(() => { busqueda = input.value; render() }, 120)
  })
  input.addEventListener("keydown", e => { if(e.key === "Escape" && input.value){ e.preventDefault(); limpiarBusqueda() } })
  $("fmLimpiar").addEventListener("click", limpiarBusqueda)

  // Selector desplegable de categoría
  $("fmSelBtn").addEventListener("click", () => selAbierto ? cerrarSelector(false) : abrirSelector())
  $("fmSelBtn").addEventListener("keydown", e => {
    if(e.key === "ArrowDown" || e.key === "ArrowUp"){ e.preventDefault(); abrirSelector() }
  })
  $("fmSelLista").addEventListener("click", e => {
    const o = e.target.closest(".fm-opcion"); if(o) elegirCategoria(o.dataset.cat)
  })
  $("fmSelLista").addEventListener("keydown", e => {
    const ops = Array.from($("fmSelLista").querySelectorAll(".fm-opcion"))
    const i = ops.indexOf(document.activeElement)
    if(e.key === "ArrowDown"){ e.preventDefault(); ops[Math.min(i + 1, ops.length - 1)].focus() }
    else if(e.key === "ArrowUp"){ e.preventDefault(); ops[Math.max(i - 1, 0)].focus() }
    else if(e.key === "Home"){ e.preventDefault(); ops[0].focus() }
    else if(e.key === "End"){ e.preventDefault(); ops[ops.length - 1].focus() }
    else if(e.key === "Enter" || e.key === " "){ e.preventDefault(); if(i >= 0) elegirCategoria(ops[i].dataset.cat) }
    else if(e.key === "Escape"){ e.preventDefault(); cerrarSelector(true) }
    else if(e.key === "Tab"){ cerrarSelector(false) }
  })
  // Se cierra al tocar fuera
  document.addEventListener("click", e => { if(selAbierto && !$("fmSelector").contains(e.target)) cerrarSelector(false) })

  $("fmGrid").addEventListener("click", e => {
    const c = e.target.closest("[data-copiar]"); if(c){ copiarFormula(c); return }
    const m = e.target.closest("[data-mas]")
    if(m){
      const p = m.parentNode.querySelector(".fm-comp")
      const abierta = p.classList.toggle("corta") === false
      m.setAttribute("aria-expanded", abierta)
      const f = formulas.find(x => x.id === m.parentNode.dataset.id)
      m.textContent = abierta ? "Ver menos" : `Ver completa (${f ? f.componentes.length : ""} componentes)`
    }
  })

  window.addEventListener("hashchange", abrirPorHash)
}

iniciarEventos()
cargar()
